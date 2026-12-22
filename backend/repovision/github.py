"""Read public GitHub metadata and commit history for an indexed snapshot."""

from collections import OrderedDict
from datetime import datetime, timezone
from http.client import HTTPException
import json
import re
from threading import Lock
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import ProxyHandler, Request, build_opener

from .ingest import NoRedirect, RepositoryError, Snapshot, github_target

MAX_RESPONSE = 1_500_000
HISTORY_LIMIT = 30
CACHE_SECONDS = 300
SHA = re.compile(r"[0-9a-f]{40}")


def _summary(data: dict) -> dict:
    stars, forks, branch = data["stargazers_count"], data["forks_count"], data["default_branch"]
    if not (type(stars) is int and type(forks) is int and isinstance(branch, str)):
        raise ValueError
    summary = {"stars": stars, "forks": forks, "default_branch": branch[:255]}
    parent = data.get("parent")
    if isinstance(parent, dict) and isinstance(parent.get("full_name"), str):
        summary["original"] = parent["full_name"][:140]
    return summary


def _commit(row: dict) -> dict:
    sha, commit, parents = row["sha"], row["commit"], row["parents"]
    if not isinstance(parents, list):
        raise ValueError
    parent = parents[0]["sha"] if parents else None
    if not SHA.fullmatch(sha) or (parent is not None and not SHA.fullmatch(parent)):
        raise ValueError
    date = commit["committer"]["date"]
    if not isinstance(date, str) or not date.endswith("Z"):
        raise ValueError
    datetime.fromisoformat(date)
    # Only keep the public account login, never the raw Git author record or signature.
    login = (row.get("author") or {}).get("login", "")
    if not isinstance(login, str):
        raise ValueError
    return {
        "sha": sha,
        "parent": parent,
        "title": commit["message"].partition("\n")[0].strip()[:180] or "Untitled commit",
        "author": login[:100],
        "date": date,
    }


def _history(data: list) -> list[dict]:
    if not isinstance(data, list):
        raise ValueError
    return [_commit(row) for row in data[:HISTORY_LIMIT]]


class GitHubClient:
    """Serialize requests and bound the cache to small, normalized responses."""

    def __init__(self):
        self.cache = OrderedDict()
        self.lock = Lock()
        self.retry_at = 0

    def activity(self, snapshot: Snapshot, path: str | None = None) -> dict:
        if not snapshot.origin.startswith("https://github.com/"):
            raise RepositoryError("not_github", "History is available for public GitHub imports.")
        owner, repo, _ = github_target(snapshot.origin, "")
        if not snapshot.commit or not SHA.fullmatch(snapshot.commit):
            raise RepositoryError("unverified_commit", "This archive has no commit ID. Reopen it with a full commit SHA.", 409)
        query = {"sha": snapshot.commit, "per_page": str(HISTORY_LIMIT)}
        if path is not None:
            if path not in snapshot.files:
                raise RepositoryError("unknown_file", "Choose a file in this index.", 404)
            query["path"] = path
        endpoint = f"https://api.github.com/repos/{owner}/{repo}"
        summary = self._get(endpoint, _summary) if path is None else {}
        commits = self._get(endpoint + "/commits?" + urlencode(query), _history)
        return {**summary, "commits": commits}

    def _get(self, url, normalize):
        with self.lock:
            cached = self.cache.get(url)
            if cached and time.monotonic() < cached[0]:
                self.cache.move_to_end(url)
                return cached[1]
            if time.time() < self.retry_at:
                raise self._limited()
            request = Request(url, headers={
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2026-03-10",
                "User-Agent": "Repovision",
            })
            try:
                with build_opener(NoRedirect(), ProxyHandler({})).open(request, timeout=6) as response:
                    raw = response.read(MAX_RESPONSE + 1)
                    if len(raw) > MAX_RESPONSE:
                        raise ValueError
                    result = normalize(json.loads(raw))
            except HTTPError as exc:
                exc.close()
                if exc.code in (403, 429):
                    headers = exc.headers or {}
                    delay = headers.get("Retry-After", "")
                    reset = headers.get("X-RateLimit-Reset", "")
                    self.retry_at = time.time() + (int(delay) if re.fullmatch(r"[0-9]{1,8}", delay) else 60)
                    if headers.get("X-RateLimit-Remaining") == "0" and re.fullmatch(r"[0-9]{1,10}", reset):
                        self.retry_at = max(self.retry_at, int(reset))
                    raise self._limited() from exc
                raise RepositoryError("github_unavailable", "GitHub could not provide history for this revision.", 502) from exc
            except (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError, RecursionError) as exc:
                raise RepositoryError("github_unavailable", "Couldn’t load GitHub activity. The indexed code is still available.", 502) from exc
            self.cache[url] = (time.monotonic() + CACHE_SECONDS, result)
            self.cache.move_to_end(url)
            if len(self.cache) > 48:
                self.cache.popitem(last=False)
            return result

    def _limited(self):
        until = datetime.fromtimestamp(self.retry_at, timezone.utc).strftime("%H:%M:%S UTC")
        return RepositoryError("github_limited", f"GitHub has limited requests. Try again after {until}.", 429)
