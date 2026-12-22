"""Line notes are local to the indexed snapshot, including review revisions."""
from fastapi.testclient import TestClient

from repovision import api
from repovision.explain import annotate
from repovision.graph import CodeGraph
from repovision.ingest import Snapshot


def test_source_notes_are_optional_and_point_to_the_actual_definition():
    with TestClient(api.app, base_url="http://localhost") as client:
        client.get("/api/repositories/sample").raise_for_status()
        url = "/api/repositories/sample/source"
        query = {"node": "file:waypoint/routing.py", "start": 7, "limit": 7}
        assert "notes" not in client.get(url, params=query).json()
        window = client.get(url, params=dict(query, explain=True)).json()
        notes = window["notes"]
        assert len(notes) == len(window["lines"]) == 7
        assert notes[0]["label"] == "Definition"
        assert notes[1]["label"] == "Docstring"
        assert notes[2]["scope"] == "plan_route"
        assert "find_stop" in notes[2]["text"] and "origin" in notes[2]["text"]
        link = notes[2]["links"][0]
        assert link["path"] == "waypoint/catalog.py"
        target = client.get(url, params={"node": "file:" + link["path"], "start": link["line"]}).json()
        assert "def find_stop" in target["lines"][0]
        assert "false" in notes[4]["text"]
        assert "ValueError" in notes[5]["text"]
        assert "build_route" in notes[6]["text"]
        assert client.get(url, params={"node": "file:../secret", "explain": True}).status_code == 404
        assert client.get(url, params=dict(query, limit=161, explain=True)).status_code == 422


def notes_for(path, text, start=1):
    graph = CodeGraph(Snapshot("demo", "local", "HEAD", {path: text}))
    return annotate(graph, graph.source("file:" + path, start))


def test_continuations_use_context_before_the_window():
    text = "def positive(items):\n    return [\n        x for x in items\n        if x > 0\n    ]\n"
    notes = notes_for("a.py", text, 3)
    assert len(notes) == 3
    assert all(note["scope"] == "positive" and "line 2" in note["text"] for note in notes)
    assert "x > 0" in notes[0]["text"]


def test_notes_do_not_run_the_code_and_keep_physical_line_numbers():
    notes = notes_for("a.py", "@missing\nclass Thing:\n    # note\n\n    raise RuntimeError()\n")
    assert [n["label"] for n in notes] == ["Decorator", "Class", "Comment", "Blank line", "Exception"]
    assert notes_for("bad.py", "def (broken")[0]["mode"] == "hint"


def test_other_formats_get_labeled_hints_and_honest_fallbacks():
    assert notes_for("main.ts", "export const counter = 2")[0]["label"] == "Binding"
    assert notes_for("app.css", "color: red;")[0]["label"] == "Property"
    assert notes_for("README.md", "# Getting started")[0]["label"] == "Heading"
    assert notes_for("data.sql", "SELECT id")[0]["label"] == "Query"
    assert "unavailable" in notes_for("data.rs", "mystery!();")[0]["text"]

def test_full_function_outside_window_and_nested_returns():
    code = ("def parent(n: int) -> int:\n"
            "    def inner():\n"
            "        return 9000\n" + "    n += 1\n" * 160 +
            "    if n > 200:\n"
            "        raise ValueError('high')\n"
            "    return n\n"
            "def caller():\n"
            "    return parent(4)\n")
    graph = CodeGraph(Snapshot("demo", "local", "working tree", {"main.py": code}))
    window = graph.source("file:main.py", 100, 3)
    annotate(graph, window)
    guide, = window["definitions"]
    assert (guide["name"], guide["line"], guide["end"]) == ("parent", 1, 166)
    assert guide["inputs"] == "n: int" and guide["output"] == "int"
    assert [outcome["line"] for outcome in guide["outcomes"]] == [165, 166]
    assert guide["callers"][0]["line"] == 168
    assert len(window["outline"]) == 3


def test_class_guide_separates_methods_from_class_body():
    code = "class A:\n    def greet(self):\n        return 'hello'\n"
    graph = CodeGraph(Snapshot("demo", "local", "working tree", {"a.py": code}))
    window = graph.source("file:a.py", 1, 3)
    annotate(graph, window)
    cls, method = window["definitions"]
    assert cls["outcomes"] == []
    assert "greet" in cls["steps"][0]["text"]
    assert method["name"] == "A.greet" and method["outcomes"][0]["line"] == 3

def test_undocumented_result_describes_fields_without_dumping_values():
    code = "def compare(first, second):\n    return {'before': first, 'after': second, 'diff': first - second}\n"
    graph = CodeGraph(Snapshot("demo", "local", "working tree", {"compare.py": code}))
    window = graph.source("file:compare.py", 1, 1)
    annotate(graph, window)
    guide, = window["definitions"]
    assert guide["summary"] == "Returns a dictionary with fields before, after, diff."
    assert guide["outcomes"][0]["line"] == 2
