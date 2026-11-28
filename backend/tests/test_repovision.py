"""Check the indexing and evidence paths that power the workspace."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from repovision.api import app
from repovision.graph import CodeGraph
from repovision.ingest import IndexError, github_target, local_snapshot
from repovision.investigation import investigate

SAMPLE = Path(__file__).resolve().parents[2] / "examples" / "waypoint"


def sample() -> CodeGraph:
    return CodeGraph(local_snapshot(str(SAMPLE)))


def named(graph, name):
    return next(node for node in graph.nodes.values() if node["name"] == name)


def test_structural_evidence_and_impact():
    graph = sample()
    root = named(graph, "plan_route")
    caller = named(graph, "create_route")
    relation = graph.edges[caller["id"], root["id"], "calls"]
    location = relation["evidence"][0]
    assert relation["status"] == "inferred"
    assert location["path"] == "waypoint/api.py"
    assert "return plan_route" in graph.snapshot.files[location["path"]].splitlines()[location["line"] - 1]
    impact = graph.neighborhood(root["id"], "incoming")
    assert any(item["node"]["id"] == caller["id"] and item["path"] == [relation["id"]] for item in impact["matches"])
    assert graph.cycles == [["waypoint/policy.py", "waypoint/service_area.py"]]
    assert graph.search("plan_route")[0]["id"] == root["id"]


def test_endpoint_trace_and_complexity():
    graph = sample()
    endpoint = named(graph, "POST /routes")
    trace = graph.neighborhood(endpoint["id"], "outgoing", depth=4, trace=True)
    assert {item["node"]["name"]: item["depth"] for item in trace["matches"]}["plan_route"] == 2
    assert named(graph, "plan_route")["complexity"] == 2
    assert graph.source(endpoint["id"])["path"] == "waypoint/api.py"


def test_shadowed_and_unknown_calls_are_unresolved(tmp_path):
    source = tmp_path / "mod.py"
    source.write_text(
        "def target(): pass\n\n"
        "def outer(target):\n    target()\n    x = client_factory()\n    x.target()\n"
        "class Sample:\n    def run(self): self.step()\n    def step(self): pass\n",
        encoding="utf-8",
    )
    graph = CodeGraph(local_snapshot(str(tmp_path)))
    detail = graph.detail(named(graph, "outer")["id"])
    assert not detail["outgoing"]
    assert {ref["name"] for ref in detail["unresolved"]} == {"target", "client_factory", "x.target"}
    assert graph.edges[named(graph, "run")["id"], named(graph, "step")["id"], "calls"]


def test_source_is_read_without_execution_and_sensitive_files_are_skipped(tmp_path):
    (tmp_path / "main.py").write_text("raise RuntimeError('source must not run')\n", encoding="utf-8")
    (tmp_path / ".env.example").write_text("DEMO=metadata", encoding="utf-8")
    (tmp_path / "secrets.py").write_text("x = 100", encoding="utf-8")
    (tmp_path / "private.py").write_text("api_key = 'demo-value-only'", encoding="utf-8")
    (tmp_path / "node_modules").mkdir()
    (tmp_path / "node_modules" / "ignored.py").write_text("x = 1", encoding="utf-8")
    snapshot = local_snapshot(str(tmp_path))
    assert list(snapshot.files) == ["main.py"]
    assert snapshot.skipped == 1
    assert CodeGraph(snapshot).data()["stats"]["python_files"] == 1


@pytest.mark.parametrize("url", [
    "http://github.com/project/example", "https://github.com.attacker.invalid/project/example",
    "https://github.com@attacker.invalid/project/example", "https://github.com/project/example/tree/main",
])
def test_github_host_and_repository_validation(url):
    with pytest.raises(IndexError):
        github_target(url, "")
    assert github_target("https://github.com/pallets/itsdangerous", "feature/docs") == ("pallets", "itsdangerous", "feature/docs")


def test_repository_page_links_keep_only_the_github_target():
    url = "https://www.github.com/pallets/itsdangerous?tab=readme-ov-file#documentation"
    assert github_target(url, "") == ("pallets", "itsdangerous", "HEAD")


def test_api_index_source_search_and_origin(tmp_path):
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    (tmp_path / "example.py").write_text("def calculate():\n    return 42\n", encoding="utf-8")
    with client:
        opened = client.post("/api/repositories", json={"source": "local", "location": f'"{tmp_path}"'})
        assert opened.status_code == 201
        repo = "/api/repositories/" + opened.json()["id"]
        matches = client.get(repo + "/search", params={"q": "calculate"}).json()
        result = client.get(repo + "/source", params={"node": matches[0]["id"]})
        assert result.status_code == 200
        assert result.json()["lines"][1].strip() == "return 42"
        assert result.headers["cache-control"] == "no-store"
        assert client.get(repo + "/node", params={"node": "../example.py"}).status_code == 404
        assert client.post("/api/repositories", headers={"Origin": "https://outside.invalid"}, json={
            "source": "local", "location": str(tmp_path),
        }).status_code == 403


def test_agent_tool_resolution_and_citation(monkeypatch):
    from repovision import investigation
    calls = []

    def respond(_route, payload):
        calls.append(payload)
        if len(calls) == 1:
            return {"message": {"role": "assistant", "tool_calls": [
                {"function": {"name": "search_symbols", "arguments": {"query": "plan_route"}}},
                {"function": {"name": "run_command", "arguments": {"command": "not a supported operation"}}},
            ]}}
        evidence = json.loads(payload["messages"][-2]["content"])
        assert evidence[0]["name"] == "plan_route"
        assert "Tool denied" in payload["messages"][-1]["content"]
        return {"message": {"role": "assistant", "content": "The planner is in routing.py [E1]."}}

    monkeypatch.setattr(investigation, "model_request", respond)
    result = investigate(sample(), "Where is the route planner?")
    assert result["citations"]["E1"]["path"] == "waypoint/routing.py"
    assert [event["tool"] for event in result["events"]] == ["search_symbols", "denied"]


def test_agent_rejects_invented_citation(monkeypatch):
    from repovision import investigation
    monkeypatch.setattr(investigation, "model_request", lambda *args: {"message": {"role": "assistant", "content": "[E999]"}})
    result = investigate(sample(), "What does this do?")
    assert not result["citations"]
    assert "did not return" in result["answer"]
