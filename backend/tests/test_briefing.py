"""Exercise the overview and evidence used in interview practice."""

from fastapi.testclient import TestClient

from repovision.api import app
from repovision.briefing import build_briefing
from repovision.graph import CodeGraph
from repovision.ingest import Snapshot, local_snapshot


def test_briefing_extracts_readme_intro_and_setup_with_lines(tmp_path):
    (tmp_path / "README.md").write_text(
        "# Delivery map\n\n"
        "[![Build](image.svg)](https://example.test)\n\n"
        "Delivery map lists **available depots** for route planning.\n\n"
        "## Installation\n\n"
        "~~~sh\npip install delivery-map\n~~~\n",
        encoding="utf-8",
    )
    (tmp_path / "main.py").write_text(
        "def normalize_stop(name):\n    return name.strip()\n\n"
        "def plan_route(name):\n    return normalize_stop(name)\n",
        encoding="utf-8",
    )

    result = build_briefing(CodeGraph(local_snapshot(str(tmp_path))))
    assert result["intro"][0]["text"] == "Delivery map lists available depots for route planning."
    assert result["intro"][0]["source"]["line"] == 5
    assert result["commands"] == [
        {"text": "pip install delivery-map", "source": {"path": "README.md", "line": 10, "node": None}}
    ]
    flow = next(item for item in result["questions"] if "walk me through" in item["question"])
    assert "normalize_stop" in flow["answer"]


def test_javascript_repository_gets_browseable_sources_and_manifest_summary(tmp_path):
    (tmp_path / "package.json").write_text('{"description":"A small project for planning bicycle trips"}', encoding="utf-8")
    src = tmp_path / "src"
    src.mkdir()
    (src / "index.ts").write_text("export const routes = [];\n", encoding="utf-8")
    graph = CodeGraph(local_snapshot(str(tmp_path)))
    result = build_briefing(graph)
    assert result["languages"] == {"TypeScript": 1}
    assert result["intro"][0]["source"]["path"] == "package.json"
    assert graph.data()["stats"]["symbols"] == 0
    assert graph.source("file:src/index.ts")["lines"] == ["export const routes = [];"]


def test_empty_documentation_does_not_invent_purpose():
    graph = CodeGraph(Snapshot("unwritten", "/data/unwritten", "working tree", {"tool.py": "def util(): pass"}))
    result = build_briefing(graph)
    assert not result["intro"]
    assert result["readme"] is None
    assert all("problem does this project solve" not in row["question"] for row in result["questions"])


def test_centered_html_intro_ignores_image_badges():
    text = (
        '<p align="center"><img src="logo.svg" alt="A long project logo description."></p>\n'
        '<h1 align="center">Demo</h1>\n'
        '<p align="center">Explore a <b>public repository</b> with an interactive file map.</p>\n'
    )
    result = build_briefing(CodeGraph(Snapshot("demo", "/demo", "HEAD", {"README.md": text})))
    assert result["intro"] == [{
        "text": "Explore a public repository with an interactive file map.",
        "source": {"path": "README.md", "line": 3, "node": None},
    }]
    assert any("problem does this project solve" in row["question"] for row in result["questions"])


def test_sample_briefing_comes_from_readme_and_route_source():
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        result = client.get("/api/repositories/sample/briefing")
        assert result.status_code == 200
        body = result.json()
        assert "planning delivery routes" in body["intro"][0]["text"]
        answer = next(item for item in body["questions"] if "POST /routes" in item["question"])
        assert "plan_route" in answer["answer"]
        assert answer["sources"][0]["path"] == "waypoint/api.py"


def test_more_predefined_questions_cite_contract_and_failure_site():
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        briefing = client.get("/api/repositories/sample/briefing").json()
        questions = {item["question"]: item for item in briefing["questions"]}
        assert "origin" in questions["What is the contract of create_route?"]["answer"]
        failure = questions["What failure case would you test in plan_route?"]
        assert "ValueError" in failure["answer"]
        assert failure["sources"][0]["path"] == "waypoint/routing.py"
        assert any(question.startswith("What might break if") for question in questions)
