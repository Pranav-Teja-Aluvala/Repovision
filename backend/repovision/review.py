"""Compare indexed source from two revisions and find potential dependents."""

from dataclasses import replace
from difflib import SequenceMatcher
from io import BytesIO
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile
from threading import Timer

from .graph import CodeGraph
from .ingest import MAX_ENTRIES, MAX_EXPANDED, MAX_FILES, MAX_FILE_SIZE, IndexError, Snapshot, eligible, github_snapshot

SYMBOLS = {"class", "function", "method", "endpoint"}


def local_revision(snapshot: Snapshot, ref: str) -> Snapshot:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_/.-]{0,119}", ref) or ".." in ref:
        raise IndexError("Enter a branch, tag, or commit SHA.")
    root = Path(snapshot.origin)
    if not (root / ".git").exists():
        raise IndexError("Open the root of a local Git repository to compare revisions.")
    try:
        commit = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "--verify", "--end-of-options", ref + "^{commit}"],
            check=True, capture_output=True, timeout=10,
        ).stdout.decode("ascii").strip()
        if not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit):
            raise IndexError("Git did not return a commit SHA.")
        with subprocess.Popen(
            ["git", "-C", str(root), "archive", "--format=tar", commit],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        ) as process:
            timeout = Timer(20, process.kill)
            timeout.start()
            try:
                raw = process.stdout.read(MAX_EXPANDED + 1)
                if len(raw) > MAX_EXPANDED:
                    raise IndexError("The revision exceeded its source archive budget.")
                if process.wait(timeout=15):
                    raise IndexError("Git could not read this revision.")
            finally:
                timeout.cancel()
                if process.poll() is None:
                    process.kill()
    except (OSError, subprocess.SubprocessError) as exc:
        raise IndexError("Could not read that local Git revision. Check the ref and that Git is installed.") from exc

    result = Snapshot(snapshot.name, snapshot.origin, ref)
    with tarfile.open(fileobj=BytesIO(raw), mode="r:") as archive:
        for index, member in enumerate(archive):
            if index >= MAX_ENTRIES or len(result.files) >= MAX_FILES:
                result.warnings.append("The revision reached its index limit.")
                break
            path = PurePosixPath(member.name)
            if member.isfile() and not path.is_absolute() and ".." not in path.parts and "\\" not in member.name and eligible(path):
                with archive.extractfile(member) as content:
                    result.add(path.as_posix(), content.read(MAX_FILE_SIZE + 1))
    return result.check()


def revisions(graph: CodeGraph, demo: bool, base: str, head: str) -> tuple[Snapshot, Snapshot]:
    current = graph.snapshot
    if demo:
        files = dict(current.files)
        path = "waypoint/routing.py"
        files[path] = files[path].replace("    return build_route(start, end)", "    route = build_route(start, end)\n    return route", 1)
        return replace(current, files=files, ref="Demo baseline"), replace(current, ref="Waypoint sample")
    def source(ref: str) -> Snapshot:
        if current.origin.startswith("https://github.com/"):
            if ref == current.commit:
                return replace(current, ref=ref)
            return github_snapshot(current.origin, ref)
        return local_revision(current, ref)

    return source(base), source(head)


def compare(before: CodeGraph, after: CodeGraph) -> list[dict]:
    by_path = {}
    for side, graph in (("base", before), ("head", after)):
        for node in graph.nodes.values():
            if node["kind"] in SYMBOLS:
                by_path.setdefault((side, node["path"]), []).append(node)

    changes = []
    preview_budget = 600
    for path in sorted(before.snapshot.files.keys() | after.snapshot.files.keys()):
        old = before.snapshot.files.get(path)
        new = after.snapshot.files.get(path)
        if old == new:
            continue
        old_lines, new_lines = (old or "").splitlines(), (new or "").splitlines()
        edits = [op for op in SequenceMatcher(None, old_lines, new_lines, autojunk=True).get_opcodes() if op[0] != "equal"]
        targets = {}
        for side, start_col in (("head", 3), ("base", 1)):
            for node in by_path.get((side, path), []):
                if any(edit[start_col] < node["end"] and edit[start_col + 1] >= node["line"] and edit[start_col] < edit[start_col + 1] for edit in edits):
                    targets.setdefault(node["id"], {"node": node, "side": side})
        side = "base" if new is None else "head"
        graph = before if side == "base" else after
        file = graph.nodes["file:" + path]
        line = min(max(1, edits[0][1 if side == "base" else 3] + 1), file["end"]) if edits else 1
        preview = []
        for _, a, b, c, d in edits:
            for version, lines, lo, hi in (("base", old_lines, a, b), ("head", new_lines, c, d)):
                for i in range(lo, min(hi, lo + 4, lo + preview_budget)):
                    preview.append({"side": version, "line": i + 1, "text": lines[i][:240]})
                    preview_budget -= 1
            if len(preview) >= 8 or not preview_budget:
                break
        changes.append({
            "added": sum(d - c for _, _, _, c, d in edits),
            "removed": sum(b - a for _, a, b, _, _ in edits), "preview": preview,
            "path": path, "status": "added" if old is None else "removed" if new is None else "modified",
            "file": {"node": file, "side": side}, "line": line, "symbols": list(targets.values()),
        })
    return changes
