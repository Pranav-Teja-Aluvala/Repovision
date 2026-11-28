"""Check local inference and distinguish missing routes from import errors."""

from collections.abc import Iterator
from pathlib import Path
from urllib.error import HTTPError

import pytest
from fastapi.testclient import TestClient

from repovision import ingest, local_models
from repovision.api import DIST, app


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app, base_url="http://127.0.0.1:8765") as session:
        yield session


def test_invalid_link_and_missing_repo_have_distinct_errors(client, monkeypatch):
    invalid = client.post("/api/repositories", json={"source": "github", "location": "https://example.org/demo"})
    assert (invalid.status_code, invalid.json()["detail"]["code"]) == (400, "invalid_url")

    class MissingRepo:
        def open(self, request, timeout):
            raise HTTPError(request.full_url, 404, "Missing repository", None, None)

    monkeypatch.setattr(ingest, "build_opener", lambda *_: MissingRepo())
    missing = client.post("/api/repositories", json={"source": "github", "location": "https://github.com/owner/repo"})
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "repo_missing")


def test_missing_page_and_api_route_are_404(client):
    html = client.get("/not-a-page", headers={"Accept": "text/html"})
    assert html.status_code == 404
    if (DIST / "index.html").is_file():
        assert "text/html" in html.headers["content-type"]
        assert '<div id="root"></div>' in html.text
    api = client.get("/api/not-a-route", headers={"Accept": "text/html"})
    assert api.status_code == 404
    assert "application/json" in api.headers["content-type"]
    assert client.post("/api/not-a-route", json={}).status_code == 404
    assert client.get("/api/repositories").status_code == 405
    index = client.get("/api/repositories/expired-index")
    assert index.status_code == 404
    assert index.json()["detail"]["code"] == "index_expired"


def test_api_reference_is_served_locally(client):
    reference = client.get("/redoc")
    assert reference.url.path == "/docs"
    assert "text/html" in reference.headers["content-type"]
    assert "/api/repositories/{repo_id}/search" in reference.text
    assert '<a href="/openapi.json">' in reference.text


def test_validation_does_not_echo_private_request_values(client):
    marker = "private-request-value"
    invalid = client.post("/api/repositories/sample/ai/ask", json={"api_key": {"value": marker}, "question": "  "})
    assert invalid.status_code == 422
    assert marker not in invalid.text
    assert {tuple(issue["loc"]) for issue in invalid.json()["detail"]} == {("body", "api_key"), ("body", "question")}


def test_local_models_report_missing_weights(client, monkeypatch, tmp_path: Path):
    monkeypatch.setattr(local_models, "CACHE", tmp_path)
    state = client.get("/api/ai/local-models").json()
    assert not state["ready"]
    assert state["download_bytes"] > 0


def test_cached_hugging_face_models_answer_and_abstain(client):
    if not local_models.status()["ready"]:
        pytest.skip("Download the local model weights to run this CPU inference test.")
    supported = client.post("/api/repositories/sample/ai/local-ask", json={"question": "What does Waypoint plan?"})
    assert supported.status_code == 200
    answer = supported.json()
    assert answer["answer"] == "delivery routes"
    assert answer["citations"]["E1"]["path"] == "README.md"
    assert answer["citations"]["E1"]["line"] == 3

    unrelated = client.post("/api/repositories/sample/ai/local-ask", json={"question": "What color is the moon on Pluto?"})
    assert unrelated.status_code == 200
    assert not unrelated.json()["citations"]


def test_new_interview_questions_point_to_specific_evidence(client):
    questions = client.get("/api/repositories/sample/briefing").json()["questions"]
    entry = next(item for item in questions if item["question"].startswith("What are the main entry points"))
    assert "POST /routes" in entry["answer"]
    dependencies = next(item for item in questions if item["question"].startswith("Where do you declare"))
    assert dependencies["sources"][0]["path"] == "pyproject.toml"
    assert any("breakpoint" in item["question"] for item in questions)
