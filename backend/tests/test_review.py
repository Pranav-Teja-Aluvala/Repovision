from pathlib import Path
import subprocess

from fastapi.testclient import TestClient

from repovision.api import app


def test_waypoint_review_keeps_route_reachable():
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        response = client.post("/api/repositories/sample/compare", json={})
        assert response.status_code == 200, response.text
        report = response.json()
        change, = report["changes"]
        assert change["path"] == "waypoint/routing.py"
        planner = next(item["node"] for item in change["symbols"] if item["node"]["name"] == "plan_route")
        root = "/api/repositories/" + report["head"]["id"]
        result = client.get(root + "/neighborhood", params={
            "node": planner["id"], "direction": "incoming", "include_endpoints": "true",
        }).json()
        assert any(item["node"]["name"] == "POST /routes" for item in result["matches"])
        assert client.get(root + "/source", params={"node": planner["id"]}).status_code == 200


def test_local_review_compares_commits_and_keeps_deleted_source(tmp_path: Path):
    def git(*args):
        return subprocess.check_output(
            ["git", "-C", str(tmp_path), "-c", "user.name=Test", "-c", "user.email=test@example.org", *args],
            text=True,
        ).strip()

    git("init", "-q")
    old = tmp_path / "old.py"
    old.write_text("def removed():\n    return 1\n")
    new = tmp_path / "route.py"
    new.write_text("def route():\n    return 1\n")
    git("add", ".")
    git("commit", "-qm", "base")
    base = git("rev-parse", "HEAD")
    old.unlink()
    new.write_text("def route():\n    return 2\n")
    git("add", "-A")
    git("commit", "-qm", "head")
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        root = "/api/repositories"
        repo = client.post(root, json={"source": "local", "location": str(tmp_path)}).json()
        url = f"{root}/{repo['id']}/compare"
        comparison = client.post(url, json={"base": base, "head": "HEAD"})
        assert comparison.status_code == 200, comparison.text
        removed, modified = comparison.json()["changes"]
        assert (removed["status"], removed["symbols"][0]["side"]) == ("removed", "base")
        assert (modified["status"], modified["symbols"][0]["node"]["name"]) == ("modified", "route")
        assert client.get(f"{root}/{repo['id']}").status_code == 200
        assert client.post(url, json={"base": "HEAD", "head": "HEAD"}).json()["changes"] == []
        assert client.post(url, json={"base": "--help", "head": "HEAD"}).status_code == 400
