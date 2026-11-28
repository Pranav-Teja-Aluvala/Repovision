"""Extract lexical Python relationships from ASTs. Dynamic dispatch stays unresolved."""

from __future__ import annotations

import ast
from dataclasses import dataclass, field
from pathlib import PurePosixPath

DEFINITIONS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
DECISIONS = (ast.If, ast.IfExp, ast.For, ast.AsyncFor, ast.While, ast.ExceptHandler, ast.Assert)
ROUTE_VERBS = {"get", "post", "put", "delete", "patch", "options", "head", "route", "api_route", "websocket"}
WEB_FACTORIES = {"fastapi.FastAPI", "fastapi.APIRouter", "flask.Flask", "flask.Blueprint"}
UNKNOWN = ("unknown", "")


@dataclass(frozen=True)
class Binding:
    kind: str
    target: str


@dataclass
class Scope:
    id: str
    kind: str
    name: str
    parent: Scope | None = None
    bindings: dict[str, set[Binding]] = field(default_factory=dict)
    complexity: int = 1
    receiver: str = ""

    def bind(self, name: str, kind: str, target: str) -> None:
        self.bindings.setdefault(name, set()).add(Binding(kind, target))


@dataclass
class Reference:
    scope: Scope
    kind: str
    target: str
    line: int
    condition: str = ""


class PythonIndex(ast.NodeVisitor):
    def __init__(self, path: str, source: str, file_id: str):
        self.path = path
        self.source = source
        self.file = Scope(file_id, "file", PurePosixPath(path).name)
        self.scope = self.file
        module_path = list(PurePosixPath(path).with_suffix("").parts)
        if module_path[0] == "src" and len(module_path) > 1:
            module_path.pop(0)
        package_init = module_path[-1] == "__init__"
        if package_init:
            module_path.pop()
        self.module = ".".join(module_path)
        self.package = module_path if package_init else module_path[:-1]
        self.nodes: dict[str, dict] = {}
        self.scopes = {file_id: self.file}
        self.refs: list[Reference] = []
        self.assignments: list[tuple[Scope, str, str]] = []
        self.decorators: list[tuple[Scope, Scope, ast.expr]] = []
        self.limit = 12_000
        self.visited = 0

    def visit(self, node):
        self.visited += 1
        if self.visited > self.limit:
            raise ValueError("AST budget reached")
        if isinstance(node, DECISIONS):
            self.scope.complexity += 1
        elif isinstance(node, ast.BoolOp):
            self.scope.complexity += len(node.values) - 1
        elif isinstance(node, ast.comprehension):
            self.scope.complexity += 1 + len(node.ifs)
        elif isinstance(node, ast.Match):
            self.scope.complexity += sum(
                not isinstance(case.pattern, ast.MatchAs) or case.pattern.name is not None or case.guard is not None
                for case in node.cases
            )
        return super().visit(node)

    def parse(self) -> None:
        tree = ast.parse(self.source, filename=self.path)
        self.visit(tree)
        for node_id, node in self.nodes.items():
            if node["kind"] in {"function", "method"}:
                node["complexity"] = self.scopes[node_id].complexity
        self.add_endpoints()

    def definitions(self, node) -> None:
        parent = self.scope
        if isinstance(node, ast.ClassDef):
            kind = "class"
        else:
            kind = "method" if parent.kind == "class" else "function"
        qualified = node.name if parent == self.file else f"{parent.name}.{node.name}"
        symbol_id = f"{self.path}:{node.lineno}:{node.col_offset}:{qualified}"
        self.nodes[symbol_id] = {
            "id": symbol_id, "name": node.name, "qualified": qualified, "kind": kind,
            "path": self.path, "line": node.lineno, "end": node.end_lineno or node.lineno,
            "parent": parent.id, "language": "Python", "summary": safe_text((ast.get_docstring(node) or "")[:420]),
        }
        parent.bind(node.name, "symbol", symbol_id)
        for decorator in node.decorator_list:
            self.visit(decorator)
        if isinstance(node, ast.ClassDef):
            for base in node.bases:
                self.refs.append(Reference(parent, "inherits", dotted(base) or "<expression>", base.lineno, symbol_id))
                self.visit(base)
            for keyword in node.keywords:
                self.visit(keyword.value)
        else:
            for value in [*node.args.defaults, *(x for x in node.args.kw_defaults if x is not None)]:
                self.visit(value)
        child = Scope(symbol_id, kind, qualified, parent)
        self.scopes[symbol_id] = child
        if not isinstance(node, ast.ClassDef):
            args = [*node.args.posonlyargs, *node.args.args, *node.args.kwonlyargs]
            args += [arg for arg in (node.args.vararg, node.args.kwarg) if arg]
            for arg in args:
                child.bind(arg.arg, *UNKNOWN)
            if kind == "method" and args and args[0].arg in {"self", "cls"}:
                child.receiver = args[0].arg
            self.nodes[symbol_id]["signature"] = f"{'async ' if isinstance(node, ast.AsyncFunctionDef) else ''}{node.name}({ast.unparse(node.args)})"[:600]
            self.decorators.extend((parent, child, decorator) for decorator in node.decorator_list)
        self.scope = child
        try:
            for item in node.body:
                self.visit(item)
        finally:
            self.scope = parent

    visit_FunctionDef = definitions
    visit_AsyncFunctionDef = definitions
    visit_ClassDef = definitions

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            first = alias.name.split(".")[0]
            self.scope.bind(alias.asname or first, "import", alias.name if alias.asname else first)
            self.refs.append(Reference(self.scope, "imports", alias.name, node.lineno))

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        if node.level and node.level > len(self.package):
            self.refs.append(Reference(self.scope, "imports", "." * node.level + (node.module or ""), node.lineno, "!unresolved"))
            for alias in node.names:
                if alias.name != "*":
                    self.scope.bind(alias.asname or alias.name, *UNKNOWN)
            return
        parts = self.package[:len(self.package) - node.level + 1] if node.level else []
        module = ".".join([*parts, *([node.module] if node.module else [])])
        for alias in node.names:
            target = f"{module}.{alias.name}" if module else alias.name
            if alias.name != "*":
                self.scope.bind(alias.asname or alias.name, "import", target)
            self.refs.append(Reference(self.scope, "imports", target, node.lineno, module))

    def visit_Call(self, node: ast.Call) -> None:
        self.refs.append(Reference(self.scope, "calls", dotted(node.func) or "<expression>", node.lineno))
        self.generic_visit(node)

    def visit_Assign(self, node: ast.Assign) -> None:
        if isinstance(node.value, ast.Call):
            factory = dotted(node.value.func)
            if factory:
                self.assignments.extend((self.scope, item.id, factory) for item in node.targets if isinstance(item, ast.Name))
        self.generic_visit(node)

    def visit_Name(self, node: ast.Name) -> None:
        if isinstance(node.ctx, (ast.Store, ast.Del)):
            self.scope.bind(node.id, *UNKNOWN)

    def visit_Global(self, node: ast.Global) -> None:
        for name in node.names:
            self.scope.bind(name, *UNKNOWN)

    visit_Nonlocal = visit_Global

    def visit_ExceptHandler(self, node: ast.ExceptHandler) -> None:
        if node.name:
            self.scope.bind(node.name, *UNKNOWN)
        self.generic_visit(node)

    def visit_MatchAs(self, node: ast.MatchAs) -> None:
        if node.name:
            self.scope.bind(node.name, *UNKNOWN)
        self.generic_visit(node)

    def visit_MatchStar(self, node: ast.MatchStar) -> None:
        if node.name:
            self.scope.bind(node.name, *UNKNOWN)

    def visit_MatchMapping(self, node: ast.MatchMapping) -> None:
        if node.rest:
            self.scope.bind(node.rest, *UNKNOWN)
        self.generic_visit(node)

    def visit_Lambda(self, node: ast.Lambda) -> None:
        for value in [*node.args.defaults, *(x for x in node.args.kw_defaults if x is not None)]:
            self.visit(value)
        # A lambda has a distinct runtime scope and no indexed symbol.

    def add_endpoints(self) -> None:
        factories = set()
        for scope, name, factory in self.assignments:
            first, _, suffix = factory.partition(".")
            binding = lookup(scope, first)
            imported = ".".join(filter(None, (binding.target, suffix))) if binding and binding.kind == "import" else ""
            if imported in WEB_FACTORIES:
                factories.add((scope.id, name))
        for parent, function, decorator in self.decorators:
            if not isinstance(decorator, ast.Call) or not decorator.args:
                continue
            access = dotted(decorator.func)
            argument = decorator.args[0]
            if not access or not isinstance(argument, ast.Constant) or not isinstance(argument.value, str):
                continue
            owner, _, verb = access.partition(".")
            if (parent.id, owner) not in factories or verb not in ROUTE_VERBS:
                continue
            label = safe_text(f"{verb.upper()} {argument.value}"[:180])
            endpoint_id = f"endpoint:{function.id}:{decorator.lineno}:{decorator.col_offset}"
            self.nodes[endpoint_id] = {
                "id": endpoint_id, "name": label, "qualified": label, "kind": "endpoint",
                "path": self.path, "parent": self.file.id, "line": decorator.lineno,
                "end": decorator.end_lineno or decorator.lineno, "language": "Python",
            }
            self.refs.append(Reference(function, "exposes", endpoint_id, decorator.lineno))


def lookup(scope: Scope, name: str) -> Binding | None:
    current: Scope | None = scope
    while current:
        if name in current.bindings:
            bindings = current.bindings[name]
            return next(iter(bindings)) if len(bindings) == 1 else None
        current = current.parent
        # Method bodies and nested classes do not close over a class namespace.
        while current and current.kind == "class":
            current = current.parent
    return None


def dotted(node: ast.AST) -> str:
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if not isinstance(node, ast.Name):
        return ""
    return ".".join([node.id, *reversed(parts)])

def safe_text(value: str) -> str:
    return value.encode("utf-8", errors="replace").decode("utf-8")