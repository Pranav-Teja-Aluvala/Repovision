"""Exercise GitHub REST requests without requiring a token or network."""

from io import BytesIO
import json
import tarfile
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
import pytest

from repovision import api, github, ingest, review
from repovision.graph import CodeGraph
from repovision.ingest import RepositoryError, Snapshot

HEAD = "a" * 40
PARENT = "b" * 40
ORIGIN = "https://github.com/example/demo"
FILE = "lib/one & two.py"


def snapshot():
    return Snapshot("demo", ORIGIN, "feature/demo", {FILE: "x = 1\n"}, commit=HEAD)


@pytest.fixture
def remote(monkeypatch):
    requests = []
    responses = []

    class Remote:
        def open(self, request, timeout):
            requests.append(request)
            result = responses.pop(0)
            if isinstance(result, Exception):
                raise result
            return BytesIO(result if isinstance(result, bytes) else json.dumps(result).encode())

    monkeypatch.setattr(github, "build_opener", lambda *_: Remote())
    monkeypatch.setattr(api, "github", github.GitHubClient())
    return requests, responses


def test_archive_provides_immutable_commit_even_without_readme(monkeypatch):
    archive = BytesIO()
    with tarfile.open(fileobj=archive, mode="w:gz", pax_headers={"comment": HEAD}) as handle:
        info = tarfile.TarInfo("demo-main/module.py")
        info.size = 4
        handle.addfile(info, BytesIO(b"x=1\n"))

    class Remote:
        def open(self, request, timeout):
            assert request.full_url == "https://codeload.github.com/example/demo/tar.gz/HEAD"
            return BytesIO(archive.getvalue())

    monkeypatch.setattr(ingest, "build_opener", lambda *_: Remote())
    graph = CodeGraph(ingest.github_snapshot("example/demo"))
    assert graph.data()["repository"]["commit"] == HEAD
    assert graph.snapshot.ref == "HEAD"


def test_activity_is_scoped_cached_and_trimmed(remote, monkeypatch):
    requests, responses = remote
    monkeypatch.setattr(api, "github_snapshot", lambda *_: snapshot())
    change = {
        "sha": HEAD, "parents": [{"sha": PARENT}, {"sha": "c" * 40}],
        "author": {"login": "octo"},
        "commit": {"message": "Update module\n\nextra details", "author": {"email": "test@example.org"},
                   "committer": {"date": "2026-03-20T00:00:00Z"}},
    }
    responses.extend([
        {"stargazers_count": 4, "forks_count": 2, "default_branch": "main"},
        [change, {**change, "sha": PARENT, "parents": [], "author": None}], [change],
    ])
    with TestClient(api.app, base_url="http://localhost") as client:
        index = client.post("/api/repositories", json={"source": "github", "location": ORIGIN}).json()
        url = f"/api/repositories/{index['id']}/github"
        result = client.get(url)
        assert result.status_code == 200
        data = result.json()
        assert (data["stars"], data["forks"], data["default_branch"]) == (4, 2, "main")
        assert data["commits"][0] == {
            "sha": HEAD, "parent": PARENT, "title": "Update module", "author": "octo", "date": "2026-03-20T00:00:00Z",
        }
        assert data["commits"][1]["parent"] is None
        assert data["commits"][1]["author"] == ""
        assert "extra details" not in result.text and "test@example.org" not in result.text
        assert client.get(url).json() == data
        assert client.get(url, params={"path": FILE}).json() == {"commits": data["commits"][:1]}
        assert client.get(url, params={"path": "missing.py"}).status_code == 404
        assert client.get("/api/repositories/sample/github").status_code == 400
    assert len(requests) == 3
    assert requests[0].full_url == "https://api.github.com/repos/example/demo"
    for request in requests:
        assert request.host == "api.github.com" and request.type == "https"
        assert request.get_method() == "GET" and not request.has_header("Authorization")
        assert request.get_header("X-github-api-version") == "2026-03-10"
    assert parse_qs(urlsplit(requests[1].full_url).query) == {"sha": [HEAD], "per_page": ["30"]}
    assert parse_qs(urlsplit(requests[2].full_url).query)["path"] == [FILE]


@pytest.mark.parametrize("origin,commit", [
    ("/tmp/test", HEAD), ("https://github.com.attacker.invalid/a/b", HEAD), (ORIGIN, None), (ORIGIN, "main"),
])
def test_private_and_unpinned_snapshots_never_make_requests(remote, origin, commit):
    with pytest.raises(RepositoryError):
        api.github.activity(Snapshot("demo", origin, "HEAD", commit=commit))
    assert not remote[0]


@pytest.mark.parametrize("failure", [
    URLError("connection lost"), b"not json", b" " * (github.MAX_RESPONSE + 1), {"unexpected": True},
    [{"sha": "bad", "parents": [], "commit": {}}],
])
def test_bad_history_is_recoverable(remote, failure):
    remote[1].extend([failure, []])
    with pytest.raises(RepositoryError) as error:
        api.github.activity(snapshot(), FILE)
    assert error.value.status == 502
    assert api.github.activity(snapshot(), FILE) == {"commits": []}


def test_rate_limit_blocks_retries_until_reset(remote, monkeypatch):
    requests, responses = remote
    responses.extend([HTTPError(ORIGIN, 403, "limited", {
        "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1300",
    }, None), []])
    now = 1000
    monkeypatch.setattr(github.time, "time", lambda: now)
    for now in (1000, 1200):
        with pytest.raises(RepositoryError) as error:
            api.github.activity(snapshot(), FILE)
        assert error.value.status == 429
    assert len(requests) == 1
    now = 1301
    assert api.github.activity(snapshot(), FILE) == {"commits": []}


def test_review_reuses_the_matching_archive_only(monkeypatch):
    calls = []
    current = snapshot()
    monkeypatch.setattr(review, "github_snapshot", lambda url, ref: calls.append(ref) or Snapshot("demo", url, ref))
    before, after = review.revisions(CodeGraph(current), False, PARENT, HEAD)
    assert calls == [PARENT]
    assert before.ref == PARENT and after.ref == HEAD
    assert after.files is current.files and current.ref == "feature/demo"

def test_activity_includes_parent_when_github_reports_a_fork(remote):
    _, responses = remote
    responses.extend([{"stargazers_count": 0, "forks_count": 1, "default_branch": "main",
                       "parent": {"full_name": "example/original"}}, []])
    assert api.github.activity(snapshot())["original"] == "example/original"
