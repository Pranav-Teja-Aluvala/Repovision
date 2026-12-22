"""Turn repository documentation and indexed facts into a short, source-linked briefing."""

from __future__ import annotations

import json
import re
import tomllib
from collections import Counter
from pathlib import PurePosixPath

from .graph import CodeGraph
from .ingest import find_readme

STOP_SECTIONS = re.compile(r"^(install|quick.?start|setup|run locally|usage|example|develop|test|contribut|support|license|links|resources|table of contents)", re.I)
SETUP_SECTIONS = re.compile(r"install|quick.?start|setup|getting started|run locally|develop|testing|running tests|^usage$", re.I)
COMMAND = re.compile(r"^(?:[$>]\s+)?(?:python(?:3)?(?:\s|$)|py\s|pipx?\s|uv\s|poetry\s|pytest\b|npm\s|pnpm\s|yarn\b|bun\s|make\s|docker\s|go\s|cargo\s|dotnet\s|mvn\s|gradle\s|git clone\s)")


def plain(markdown: str) -> str:
    markdown = re.sub(r"!\[[^\]]*\]\([^)]*\)|!\[[^\]]*\]\[[^\]]*\]", "", markdown)
    markdown = re.sub(r"\[([^\]]+)\]\([^)]+\)|\[([^\]]+)\]\[[^\]]*\]", lambda match: match.group(1) or match.group(2), markdown)
    markdown = re.sub(r"(?<=\w)_+(?=\w)", "\x01", markdown)
    markdown = re.sub(r"[*~]+|(?<!\w)_+|_+(?!\w)|\x60", "", markdown)
    markdown = re.sub(r"<[^>]+>", "", markdown)
    return re.sub(r"\s+", " ", markdown.replace("\x01", "_")).strip()


def bounded(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[:limit].rsplit(" ", 1)[0] + "…"


def evidence(path: str, line: int = 1, node: str | None = None) -> dict:
    return {"path": path, "line": line, "node": node}


def node_evidence(node: dict) -> dict:
    return evidence(node["path"], node.get("line", 1), node["id"])


def read_readme(path: str, source: str) -> tuple[list[dict], list[dict]]:
    paragraphs: list[dict] = []
    commands: list[dict] = []
    paragraph: list[str] = []
    line_start = 1
    section = ""
    fence = ""
    intro = True
    comment = False

    def finish() -> None:
        if paragraph and intro and len(paragraphs) < 3:
            text = plain(" ".join(paragraph))
            is_example_leadin = bool(re.match(r"^(?:here.s how|here.s an example|for example|as an example)\b", text, re.I))
            if len(text) >= 35 and not is_example_leadin and sum(char.isalpha() for char in text) >= 20:
                paragraphs.append({"text": bounded(text, 520), "source": evidence(path, line_start)})
        paragraph.clear()

    for line_number, raw in enumerate(source.splitlines()[:1200], 1):
        line = raw.strip()
        if comment or "<!--" in line:
            comment = "-->" not in line
            finish()
            continue
        if line.startswith(("\x60\x60\x60", "~~~")):
            finish()
            if not fence:
                fence = line[:3]
            elif line.startswith(fence):
                fence = ""
            continue
        if fence or raw.startswith("    "):
            finish()
            if len(commands) < 6 and (SETUP_SECTIONS.search(section) or not section) and COMMAND.match(line):
                commands.append({"text": bounded(re.sub(r"^[$>]\s+", "", line), 230), "source": evidence(path, line_number)})
            continue
        if line.startswith("#"):
            finish()
            section = line.lstrip("# ").strip()
            if STOP_SECTIONS.match(section):
                intro = False
            continue
        if re.fullmatch(r"[=-]{3,}", line):
            section = " ".join(paragraph)
            paragraph.clear()
            if STOP_SECTIONS.match(section):
                intro = False
            continue
        # GitHub READMEs often put the project description in a centered
        # paragraph with the logo and badges in adjacent HTML blocks.
        if re.fullmatch(r"<p(?:\s+[^>]*)?>.+</p>", line, re.I):
            finish()
            line_start = line_number
            paragraph.append(line)
            finish()
            continue
        if not line or line.startswith(("!", "[![", "<", "|")) or re.match(r"\[[^\]]+\]:", line):
            finish()
            continue
        if not paragraph:
            line_start = line_number
        paragraph.append(line)
        if sum(map(len, paragraph)) > 1200:
            finish()
    finish()
    return paragraphs, commands


def manifest_description(files: dict[str, str]) -> list[dict]:
    for name in ("pyproject.toml", "package.json"):
        text = files.get(name)
        if not text:
            continue
        try:
            if name.endswith(".toml"):
                manifest = tomllib.loads(text)
                value = manifest.get("project", {}).get("description") or manifest.get("tool", {}).get("poetry", {}).get("description")
            else:
                value = json.loads(text).get("description")
        except (ValueError, AttributeError, RecursionError):
            continue
        if isinstance(value, str) and value.strip():
            line = next((i for i, row in enumerate(text.splitlines(), 1) if re.match(r'\s*"?description"?\s*[:=]', row)), 1)
            return [{"text": bounded(value.strip().encode("utf-8", "replace").decode(), 520), "source": evidence(name, line)}]
    return []


def build_briefing(graph: CodeGraph) -> dict:
    snapshot = graph.snapshot
    readme = find_readme(snapshot.files)
    readme_content = snapshot.files[readme] if readme else ""
    intro, commands = read_readme(readme, readme_content) if readme else ([], [])
    intro = intro or manifest_description(snapshot.files)
    files = [item for item in graph.nodes.values() if item["kind"] in {"file", "config"}]
    languages = Counter(item["language"] for item in files if item.get("language") not in {None, "Markdown", "Config"})
    tests = [item for item in files if (
        any(part.lower() in {"tests", "test", "__tests__"} for part in PurePosixPath(item["path"]).parts[:-1])
        or re.search(r"(?:^test_|_test\.py$|\.(?:test|spec)\.[jt]sx?$)", item["name"], re.I)
    )]
    activity: Counter[str] = Counter()
    callees: dict[str, list[dict]] = {}
    for edge in graph.edges.values():
        if edge["kind"] == "calls" and edge["source"] != edge["target"]:
            activity[edge["source"]] += 1
            activity[edge["target"]] += 1
            if edge["source"] not in callees:
                callees[edge["source"]] = []
            callees[edge["source"]].append(edge)
    endpoints = [item for item in graph.nodes.values() if item["kind"] == "endpoint"]
    candidates = [item for item in graph.nodes.values() if item["kind"] in {"function", "class"} and not item["name"].startswith("_") and not item["name"].startswith("test_") and not any(part in {"tests", "test"} for part in item["path"].split("/")[:-1])]
    documented_symbols = set(re.findall(r"\b[A-Za-z_]\w*\b", readme_content))
    candidates.sort(key=lambda item: (
        item["name"] not in documented_symbols,
        not bool(item.get("summary")) if item["name"] in documented_symbols else False,
        -activity[item["id"]],
        -len(callees.get(item["id"], [])),
        item["path"],
        item.get("line", 0),
    ))
    routes = [
        (graph.nodes[a], graph.nodes[b])
        for a, b, kind in graph.edges if kind == "exposes"
    ]
    routes.sort(key=lambda pair: (-len(callees.get(pair[0]["id"], [])), pair[1]["path"], pair[1]["line"]))
    if routes:
        flow, entry = routes[0]
    else:
        flow = candidates[0] if candidates else None
        entry = None

    locations = ([entry] if entry else []) + candidates[:3]
    highlights = [
        {"name": item["name"], "kind": item["kind"], "description": item.get("summary") or (
            "Route handler identified from a source decorator." if item["kind"] == "endpoint" else
            (f"{activity[item['id']]} indexed call connections." if activity[item["id"]] else "Defined in the indexed source.")
        ), "source": node_evidence(item)}
        for item in locations
    ]
    if not highlights:
        highlights = [
            {"name": item["name"], "kind": item["kind"], "description": "Available in the indexed source.", "source": node_evidence(item)}
            for item in sorted(files, key=lambda f: (f in tests, not bool(re.fullmatch(r"(main|index|app|server|cli)\.[cm]?[jt]sx?", f["name"], re.I)),
                                                     not f["name"].lower().endswith((".js", ".jsx", ".ts", ".tsx", ".py")), f["path"]))
            if item["path"] != readme
        ][:3]
    questions = []
    if intro:
        questions.append({
            "question": "What problem does this project solve?",
            "answer": intro[0]["text"],
            "sources": [intro[0]["source"]],
            "followup": "Add who you built it for and one decision you personally made.",
        })
    if flow:
        outgoing = callees.get(flow["id"], [])[:4]
        children = list(dict.fromkeys(graph.nodes[edge["target"]]["name"] for edge in outgoing))
        subject = entry["name"] if entry else flow["name"]
        answer = f"The route is handled by {flow['name']}." if entry else f"Start with {flow['name']} in {flow['path']}."
        if children:
            answer += " The source shows calls to " + ", ".join(children) + "."
        elif flow.get("summary"):
            answer += " " + bounded(plain(flow["summary"]), 280)
        bases = [graph.nodes[target]["qualified"] for _, target, kind in graph.network.out_edges(flow["id"], keys=True) if kind == "inherits"]
        if bases:
            answer += " It inherits from " + ", ".join(bases[:3]) + "."
        questions.append({
            "question": f"Can you walk me through {subject}?",
            "answer": answer,
            "sources": [node_evidence(entry or flow), node_evidence(flow)] if entry else [node_evidence(flow)],
            "followup": "Explain one input, what the code does with it, and the result. The graph shows possible calls from source.",
        })
    folders = Counter(item["path"].split("/")[0] for item in files if "/" in item["path"])
    if folders:
        common = [folder for folder, _ in folders.most_common(3)]
        examples = [next(item for item in files if item["path"].startswith(folder + "/")) for folder in common]
        questions.append({
            "question": "How is the code organized?",
            "answer": "The indexed files are grouped under " + ", ".join(common) + ". Start with a representative file from each area.",
            "sources": [node_evidence(item) for item in examples],
            "followup": "Explain which folder owns the main behavior and why you put supporting code where you did.",
        })
    if graph.cycles:
        cycle = graph.cycles[0]
        questions.append({
            "question": "What would you improve first?",
            "answer": "One place to investigate is the import cycle between " + ", ".join(cycle[:3]) + (" and other files" if len(cycle) > 3 else "") + ". A shared module is one option if both sides need the same declarations.",
            "sources": [evidence(path) for path in cycle[:3]],
            "followup": "Explain whether the cycle causes a real problem before proposing a refactor.",
        })
    if tests or commands:
        questions.append({
            "question": "How do you verify a change?",
            "answer": (
                "The repository includes test files such as " + ", ".join(item["path"] for item in tests[:3]) + ". Pick a test and explain the behavior it checks."
                if tests else "The README provides commands you can use to set up or run the project. Use a documented example to explain how you would check the result."
            ),
            "sources": [node_evidence(item) for item in tests[:3]] if tests else [commands[0]["source"]],
            "followup": "Be ready to describe a failure case and how you would reproduce it.",
        })
    if flow and flow.get("signature"):
        questions.append({
            "question": f"What is the contract of {flow['name']}?",
            "answer": f"The declared signature is {flow['signature']}. The implementation shows how those inputs are used.",
            "sources": [node_evidence(flow)],
            "followup": "Describe a valid input, the resulting value, and one case the signature alone does not convey.",
        })

    change_target = next((item for item in candidates if any(
        kind == "calls" and caller != item["id"]
        for caller, _, kind in graph.network.in_edges(item["id"], keys=True)
    )), None)
    if change_target:
        incoming = list(dict.fromkeys(caller for caller, _, kind in graph.network.in_edges(change_target["id"], keys=True)
                                      if kind == "calls" and caller != change_target["id"]))[:3]
        names = [graph.nodes[caller]["qualified"] for caller in incoming]
        questions.append({
            "question": f"What might break if you changed {change_target['name']}?",
            "answer": "Start by reviewing the indexed callers " + ", ".join(names) + ". Compare what they pass in and how they use the result.",
            "sources": [node_evidence(change_target)] + [graph.edges[(caller, change_target["id"], "calls")]["evidence"][0] for caller in incoming],
            "followup": "Propose a small regression test that would catch a breaking change.",
        })

    for item in candidates[:12]:
        lines = snapshot.files.get(item["path"], "").splitlines()
        start = item.get("line", 1)
        stop = min(start + 150, item.get("end", start))
        failure = next(((line, match.group(1)) for line in range(start, stop + 1)
                        if line <= len(lines) and (match := re.match(r"\s*raise\s+([A-Za-z_]\w*)\b", lines[line - 1]))), None)
        if failure:
            line, exception = failure
            questions.append({
                "question": f"What failure case would you test in {item['name']}?",
                "answer": f"The source raises {exception}. Check the condition immediately above the raise and build a minimal input that reaches it.",
                "sources": [evidence(item["path"], line, item["id"])],
                "followup": "Explain what a caller should do after the failure and how you would assert that behavior.",
            })
            break

    if commands:
        questions.append({
            "question": "How would you get a new contributor running locally?",
            "answer": "The README documents these starting commands: " + " · ".join(item["text"] for item in commands[:2]),
            "sources": [item["source"] for item in commands[:2]],
            "followup": "Explain one prerequisite and what you would show in the first working demo.",
        })
    if len(routes) >= 2:
        examples = routes[:3]
        questions.append({
            "question": "What are the main entry points, and why are they separate?",
            "answer": "The source maps " + ", ".join(f"{route['name']} to {handler['name']}" for handler, route in examples) + ". Compare their separate inputs and responsibilities.",
            "sources": [node_evidence(route) for _, route in examples],
            "followup": "Explain which route you would extend for a new feature and why.",
        })

    modules = {"pyproject.toml": r"^\s*dependencies\s*=", "package.json": r'^\s*"dependencies"\s*:', "requirements.txt": r"^\s*[A-Za-z][\w.-]*"}
    for path, pattern in modules.items():
        raw = snapshot.files.get(path, "")
        declaration = next((line for line, row in enumerate(raw.splitlines(), 1) if re.match(pattern, row)), None)
        if declaration:
            questions.append({
                "question": "Where do you declare runtime dependencies?",
                "answer": f"The dependency declarations are in {path}. Use that file to identify a dependency, then find where the source imports it.",
                "sources": [evidence(path, declaration)],
                "followup": "Pick one dependency and explain what would change if you replaced it.",
            })
            break

    connected = next(((item, callees[item["id"]][0]) for item in candidates if callees.get(item["id"])), None)
    if connected:
        caller, edge = connected
        callee = graph.nodes[edge["target"]]
        questions.append({
            "question": f"Where would you put a breakpoint to debug {caller['name']}?",
            "answer": f"Start at {caller['name']}, then inspect the call to {callee['name']} and compare its input with the result returned to the caller.",
            "sources": [edge["evidence"][0], node_evidence(callee)],
            "followup": "Describe the value you would inspect at each step before changing the code.",
        })
    return {
        "intro": intro, "commands": commands, "highlights": highlights, "questions": questions,
        "readme": {"source": evidence(readme), "raw_url": snapshot.readme_url, "fetched_raw": snapshot.readme_from_raw} if readme else None,
        "languages": dict(languages.most_common()), "tests": len(tests), "endpoints": len(endpoints),
    }
