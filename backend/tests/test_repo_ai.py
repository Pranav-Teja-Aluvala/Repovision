"""Verify cloud request wiring and evidence validation without a live API key."""

import json
from io import BytesIO
from urllib.parse import urlsplit

from fastapi.testclient import TestClient

from repovision import repo_ai
from repovision.api import app


def canned_output(model_input):
    return {
        "source_digest": model_input["source_digest"],
        "paragraphs": [
            {"topic": "purpose", "text": "Waypoint plans delivery routes.", "sources": ["E1"]},
            {"topic": "tradeoffs", "text": "Unsupported assertion.", "sources": ["E999"]},
        ],
        "questions": [
            {"question": "How do you explain the routing flow?", "answer": "It plans a route for two stops.",
             "followup": "Explain a stop that falls outside the service area.", "sources": ["E1"]},
        ],
    }


def test_openai_requests_and_followup_are_grounded(monkeypatch):
    calls = []

    class FakeOpener:
        def open(self, request, timeout):
            assert urlsplit(request.full_url).hostname == "api.openai.com"
            assert request.get_header("Authorization") == "Bearer test-key"
            payload = json.loads(request.data)
            calls.append(payload)
            evidence = json.loads(payload["input"])
            schema = payload["text"]["format"]["schema"]
            answer = canned_output(evidence) if "paragraphs" in schema["properties"] else {
                "answer": "The README explains its route input and result.",
                "sources": ["E1"],
            }
            return BytesIO(json.dumps({
                "status": "completed",
                "output": [{"type": "message", "content": [{"type": "output_text", "text": json.dumps(answer)}]}],
            }).encode())

    monkeypatch.setattr(repo_ai, "build_opener", lambda *_: FakeOpener())
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        brief = client.post("/api/repositories/sample/ai/brief", json={"api_key": "test-key"})
        assert brief.status_code == 200
        assert brief.json()["paragraphs"] == [
            {"topic": "purpose", "text": "Waypoint plans delivery routes.",
             "sources": [{"path": "README.md", "line": 1, "node": None}]}
        ]
        assert len(brief.json()["questions"]) == 1
        assert "test-key" not in brief.text
        answer = client.post("/api/repositories/sample/ai/ask", json={
            "api_key": "test-key", "question": "How does plan_route work?",
        })
        assert answer.status_code == 200
        assert answer.json()["citations"]["E1"]["path"] == "README.md"

    assert len(calls) == 2
    assert all(not call["store"] and call["text"]["format"]["strict"] for call in calls)
    assert "test-key" not in json.dumps(calls)
    assert any("routing.py" in item["path"] for item in json.loads(calls[1]["input"])["evidence"])


def test_chatgpt_prompt_round_trip_and_missing_key(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        assert client.get("/api/ai/provider").json()["configured"] is False
        assert client.post("/api/repositories/sample/ai/brief", json={}).status_code == 400
        prepared = client.get("/api/repositories/sample/ai/prompt").json()
        inputs = json.loads(prepared["prompt"].split("\n\n")[-1])
        assert prepared["files"] > 1
        assert inputs["evidence"][0]["path"] == "README.md"

        reply = canned_output(inputs)
        accepted = client.post("/api/repositories/sample/ai/import", json={"response": json.dumps(reply)})
        assert accepted.status_code == 200
        assert accepted.json()["model"] == "ChatGPT"
        reply["source_digest"] = "another-repository"
        rejected = client.post("/api/repositories/sample/ai/import", json={"response": json.dumps(reply)})
        assert rejected.status_code == 422


def test_gemini_provider_reads_related_source_and_checks_citations(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-test-key")
    calls = []

    class FakeGemini:
        def open(self, request, timeout):
            assert urlsplit(request.full_url).hostname == "generativelanguage.googleapis.com"
            assert request.full_url.endswith(":generateContent")
            assert request.get_header("X-goog-api-key") == "gemini-test-key"
            assert not request.has_header("Authorization")
            payload = json.loads(request.data)
            model_input = json.loads(payload["contents"][0]["parts"][0]["text"])
            schema = payload["generationConfig"]["responseJsonSchema"]
            calls.append(model_input)
            if "paragraphs" in schema["properties"]:
                output = canned_output(model_input)
            else:
                assert any("def find_stop" in item["excerpt"] for item in model_input["evidence"])
                output = {
                    "answer": "The planner checks the requested stops.",
                    "sources": ["E1"] if len(calls) == 2 else ["E999"],
                }
            return BytesIO(json.dumps({"candidates": [{"finishReason": "STOP", "content": {"parts": [
                {"thought": True, "text": "Not part of the response."}, {"text": json.dumps(output)},
            ]}}]}).encode())

    monkeypatch.setattr(repo_ai, "build_opener", lambda *_: FakeGemini())
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        assert client.get("/api/ai/provider?source=gemini").json()["configured"] is True
        draft = client.post("/api/repositories/sample/ai/brief", json={"provider": "gemini"})
        assert draft.status_code == 200
        assert draft.json()["model"] == repo_ai.GEMINI_MODEL
        payload = {"provider": "gemini", "question": "Can you explain plan_route?"}
        first = client.post("/api/repositories/sample/ai/ask", json=payload)
        assert first.json()["citations"]["E1"]["path"] == "README.md"
        second = client.post("/api/repositories/sample/ai/ask", json=payload)
        assert second.json()["citations"] == {}
        assert "could not verify" in second.json()["answer"]