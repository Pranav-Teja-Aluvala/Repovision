"""Build and query the evidence graph independently of HTTP, AI, and presentation."""

from __future__ import annotations

import builtins
import heapq
import re
import sys
from collections import Counter, defaultdict, deque
from pathlib import PurePosixPath

import networkx as nx

from .ingest import CONFIG_FILES, LANGUAGES, Snapshot
from .python_index import PythonIndex, Reference, Scope, lookup

ROOT = "repository"
STRUCTURAL = {"contains", "exposes"}
DEPENDENCIES = {"imports", "calls", "inherits"}
MAX_NODES = 16_000
MAX_EDGES = 30_000
MAX_UNRESOLVED = 120
BUILTINS = frozenset(vars(builtins))


class CodeGraph:
    def __init__(self, snapshot: Snapshot):
        self.snapshot = snapshot
        self.nodes: dict[str, dict] = {}
        self.edges: dict[tuple[str, str, str], dict] = {}
        self.unresolved: dict[str, list[dict]] = defaultdict(list)
        self.unresolved_total: Counter[str] = Counter()
        self.network = nx.MultiDiGraph()
        self.indexes: list[PythonIndex] = []
        self.modules: dict[str, list[str]] = defaultdict(list)
        self.index_by_file: dict[str, PythonIndex] = {}
        self.warnings = snapshot.warnings.copy()
        self.cycles: list[list[str]] = []
        self.syntax_errors = 0
        self.add_node(ROOT, snapshot.name, "repository", "", None)
        self.build()

    def add_node(self, node_id: str, name: str, kind: str, path: str, parent: str | None, **details) -> None:
        self.nodes[node_id] = {
            "id": node_id, "name": name, "qualified": name, "kind": kind, "path": path,
            "parent": parent, **details,
        }
        self.network.add_node(node_id)
        if parent:
            self.add_edge(parent, node_id, "contains", path)

    def add_edge(self, source: str, target: str, kind: str, path: str, line: int = 0, status: str = "verified") -> None:
        key = (source, target, kind)
        if key not in self.edges:
            if len(self.edges) >= MAX_EDGES and kind not in STRUCTURAL:
                self.warn("Relationship limit reached. Dependency coverage is partial.")
                return
            self.edges[key] = {
                "id": str(len(self.edges)), "source": source, "target": target,
                "kind": kind, "status": status, "evidence": [],
            }
            self.network.add_edge(source, target, key=kind, id=self.edges[key]["id"])
        evidence = self.edges[key]["evidence"]
        location = {"path": path, "line": line}
        if len(evidence) < 12 and location not in evidence:
            evidence.append(location)

    def warn(self, message: str) -> None:
        if message not in self.warnings:
            self.warnings.append(message)

    def build(self) -> None:
        ast_budget = 1_400_000
        for path, text in sorted(self.snapshot.files.items()):
            parent = ROOT
            parts = PurePosixPath(path).parts
            for depth, part in enumerate(parts[:-1], start=1):
                prefix = "/".join(parts[:depth])
                directory_id = f"dir:{prefix}"
                if directory_id not in self.nodes:
                    self.add_node(directory_id, part, "directory", prefix, parent)
                parent = directory_id
            name = parts[-1]
            file_id = f"file:{path}"
            is_python = name.lower().endswith((".py", ".pyi"))
            extension = PurePosixPath(path).suffix.lower()
            language = LANGUAGES.get(extension, "Markdown" if extension in {".md", ".rst"} or name.lower() == "readme" else "Config")
            kind = "config" if name.lower() in CONFIG_FILES else "file"
            self.add_node(file_id, name, kind, path, parent, language=language, line=1, end=len(text.splitlines()) or 1)
            if not is_python:
                continue
            if ast_budget <= 0:
                self.warn("Repository AST budget reached. Some Python files have source previews only.")
                continue
            index = PythonIndex(path, text, file_id)
            try:
                index.parse()
            except (SyntaxError, ValueError, RecursionError, MemoryError) as exc:
                self.syntax_errors += 1
                self.nodes[file_id]["summary"] = f"Source indexed. AST unavailable ({type(exc).__name__})."
                continue
            finally:
                ast_budget -= index.visited
            if len(self.nodes) + len(index.nodes) > MAX_NODES:
                self.warn("Symbol budget reached. Some Python files have source previews only.")
                continue
            self.indexes.append(index)
            self.index_by_file[file_id] = index
            if index.module and not name.lower().endswith(".pyi"):
                self.modules[index.module].append(file_id)
            for node_id, node in index.nodes.items():
                self.add_node(**node_args(node_id, node))
        for index in self.indexes:
            for reference in index.refs:
                self.connect(index, reference)
        if self.syntax_errors:
            self.warn(f"AST analysis was unavailable for {self.syntax_errors} Python files.")
        self.find_cycles()

    def qualified(self, target: str) -> str | None:
        parts = target.split(".")
        for end in range(len(parts), 0, -1):
            module = ".".join(parts[:end])
            files = self.modules.get(module)
            if not files:
                continue
            if len(files) != 1:
                return None
            if end == len(parts):
                return files[0]
            index = self.index_by_file[files[0]]
            name = parts[end]
            bindings = index.file.bindings.get(name, set())
            if len(bindings) != 1:
                return None
            binding = next(iter(bindings))
            if binding.kind != "symbol":
                return None
            return self.members(binding.target, parts[end + 1:])
        return None

    def members(self, symbol_id: str, parts: list[str]) -> str | None:
        for name in parts:
            node = self.nodes[symbol_id]
            if node["kind"] != "class":
                return None
            scope = self.index_by_file[f"file:{node['path']}"].scopes[symbol_id]
            bindings = scope.bindings.get(name, set())
            if len(bindings) != 1:
                return None
            binding = next(iter(bindings))
            if binding.kind != "symbol":
                return None
            symbol_id = binding.target
        return symbol_id

    def expression(self, reference: Reference) -> str | None:
        name, *rest = reference.target.split(".")
        scope = reference.scope
        if scope.receiver == name and scope.parent and rest:
            return self.members(scope.parent.id, rest)
        binding = lookup(scope, name)
        if not binding:
            return None
        if binding.kind == "symbol":
            return self.members(binding.target, rest)
        if binding.kind == "import":
            return self.qualified(".".join([binding.target, *rest]))
        return None

    def connect(self, index: PythonIndex, ref: Reference) -> None:
        source = ref.scope.id
        destination = None
        status = "inferred"
        if ref.kind == "exposes":
            destination = ref.target
        elif ref.kind == "imports":
            status = "verified"
            if ref.condition != "!unresolved":
                destination = self.qualified(ref.target) or (self.qualified(ref.condition) if ref.condition != index.module else None)
                top = ref.target.partition(".")[0]
                if not destination and top and not any(
                    prefix in self.modules for prefix in qualified_prefixes(ref.target)
                ):
                    destination = f"external:{top}"
                    if destination not in self.nodes and len(self.nodes) < MAX_NODES:
                        self.add_node(destination, top, "external", "", ROOT,
                                      summary="Python standard library" if top in sys.stdlib_module_names else "Imported package outside this index")
                    if destination not in self.nodes:
                        destination = None
        else:
            destination = self.expression(ref)
            if destination and self.nodes[destination]["kind"] not in {"function", "method", "class"}:
                destination = None
            if ref.kind == "inherits":
                source = ref.condition
                if destination and self.nodes[destination]["kind"] != "class":
                    destination = None
        if destination:
            self.add_edge(source, destination, ref.kind, index.path, ref.line, status)
        elif ref.kind != "calls" or ref.target not in BUILTINS or lookup(ref.scope, ref.target):
            self.unresolved_total[source] += 1
            if len(self.unresolved[source]) < MAX_UNRESOLVED:
                self.unresolved[source].append({"kind": ref.kind, "name": ref.target, "path": index.path, "line": ref.line})

    def find_cycles(self) -> None:
        imports = nx.DiGraph()
        for edge in self.edges.values():
            if edge["kind"] != "imports":
                continue
            a = self.nodes[edge["source"]]["path"]
            b = self.nodes[edge["target"]]["path"]
            if a and b and a != b:
                imports.add_edge(a, b)
            elif a and edge["source"] == edge["target"]:
                imports.add_edge(a, a)
        self.cycles = sorted(
            (sorted(group) for group in nx.strongly_connected_components(imports)
             if len(group) > 1 or any(imports.has_edge(path, path) for path in group)),
            key=lambda group: (-len(group), group),
        )

    def data(self) -> dict:
        counts = Counter(node["kind"] for node in self.nodes.values())
        return {
            "repository": {"name": self.snapshot.name, "origin": self.snapshot.origin, "ref": self.snapshot.ref,
                           "commit": self.snapshot.commit},
            "nodes": list(self.nodes.values()), "edges": list(self.edges.values()),
            "stats": {
                "files": len(self.snapshot.files), "python_files": len(self.indexes),
                "symbols": sum(counts[kind] for kind in ("function", "class", "method")),
                "relationships": sum(edge["kind"] != "contains" for edge in self.edges.values()),
                "unresolved": sum(self.unresolved_total.values()), "lines": sum(node["end"] for node in self.nodes.values() if node["kind"] in {"file", "config"}),
                "cycles": len(self.cycles), "kinds": dict(counts),
            },
            "cycles": self.cycles[:50], "warnings": self.warnings,
        }

    def detail(self, symbol: str) -> dict:
        return {
            "node": self.nodes[symbol],
            "incoming": [self.edges[(a, b, kind)] for a, b, kind in self.network.in_edges(symbol, keys=True) if kind != "contains"][:100],
            "outgoing": [self.edges[(a, b, kind)] for a, b, kind in self.network.out_edges(symbol, keys=True) if kind != "contains"][:100],
            "unresolved": self.unresolved.get(symbol, [])[:25],
            "unresolved_count": self.unresolved_total[symbol],
        }

    def source(self, symbol: str, start: int | None = None, limit: int = 100) -> dict:
        node = self.nodes[symbol]
        text = self.snapshot.files.get(node["path"])
        if text is None:
            return {"path": node["path"], "start": 1, "total": 0, "lines": []}
        lines = text.splitlines()
        start = min(max(1, start if start is not None else node.get("line", 1) - 3), len(lines) or 1)
        return {"path": node["path"], "start": start, "total": len(lines), "lines": lines[start - 1:start - 1 + limit]}

    def search(self, query: str, limit: int = 20) -> list[dict]:
        needle = query.strip().lower()
        if not needle:
            return []
        terms = re.findall(r"[\w./-]+", needle)[:10]
        results = []
        for node in self.nodes.values():
            name = node["name"].lower()
            qualified = node["qualified"].lower()
            path = node["path"].lower()
            score = 100 if needle in {name, qualified} else 75 if name.startswith(needle) else 60 if needle in qualified else 40 if needle in path else 0
            if not score and terms and all(term in f"{qualified} {path}" for term in terms):
                score = 24
            if score:
                results.append((score, node))
        return [
            node for _, node in heapq.nsmallest(limit, results, key=lambda item: (-item[0], len(item[1]["qualified"]), item[1]["id"]))
        ]

    def code_search(self, query: str, limit: int = 10) -> list[dict]:
        needle = query.strip().lower()
        if not needle:
            return []
        results = []
        for path, content in self.snapshot.files.items():
            for line_number, line in enumerate(content.splitlines(), 1):
                if needle in line.lower():
                    results.append({"path": path, "line": line_number, "text": line.strip()[:280]})
                    if len(results) == limit:
                        return results
        return results

    def neighborhood(self, symbol: str, direction: str, depth: int = 3, *, trace: bool = False, include_endpoints: bool = False) -> dict:
        if symbol not in self.nodes:
            raise KeyError(symbol)
        distances = {symbol: 0}
        parents: dict[str, tuple[str, str]] = {}
        edge_ids: set[str] = set()
        pending = deque([symbol])
        allowed = {"calls", "exposes"} if trace else DEPENDENCIES
        while pending:
            current = pending.popleft()
            if distances[current] >= depth:
                continue
            incoming = direction == "incoming" or (trace and self.nodes[current]["kind"] == "endpoint")
            relations = self.network.in_edges(current, keys=True) if incoming else self.network.out_edges(current, keys=True)
            steps = [(a, b, kind, a if incoming else b) for a, b, kind in relations if kind in allowed]
            if incoming and include_endpoints and not trace:
                steps.extend((a, b, kind, b) for a, b, kind in self.network.out_edges(current, keys=True) if kind == "exposes")
            for a, b, kind, other in steps:
                edge = self.edges[(a, b, kind)]["id"]
                if other not in distances:
                    if len(distances) >= 160:
                        continue
                    distances[other] = distances[current] + 1
                    parents[other] = (current, edge)
                    pending.append(other)
                edge_ids.add(edge)
        matches = []
        for node_id in distances:
            if node_id == symbol:
                continue
            steps = []
            cursor = node_id
            while cursor != symbol:
                parent, edge = parents[cursor]
                steps.append(edge)
                cursor = parent
            matches.append({"node": self.nodes[node_id], "depth": distances[node_id], "path": list(reversed(steps))})
        return {
            "root": symbol, "matches": matches, "edges": sorted(edge_ids, key=int),
            "truncated": len(distances) >= 160,
            "unresolved": sum(self.unresolved_total[node_id] for node_id in distances),
        }


def qualified_prefixes(target: str):
    parts = target.split(".")
    return (".".join(parts[:end]) for end in range(1, len(parts) + 1))


def node_args(node_id: str, node: dict) -> dict:
    return {"node_id": node_id, **{key: value for key, value in node.items() if key != "id"}}
