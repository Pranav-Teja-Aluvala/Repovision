"""Snapshot supported text files without extracting archives or running repository code."""

from __future__ import annotations

import gzip
import io
import os
import re
import stat
import tarfile
import time
import tokenize
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

SKIP_DIRS = {
    ".git", ".hg", ".svn", ".venv", "venv", "env", "node_modules", "__pycache__",
    ".cache", ".mypy_cache", ".pytest_cache", ".ruff_cache", "build", "dist", "vendor",
    ".tox", ".nox", ".next", "site-packages", ".aws", ".ssh", ".idea", ".vscode",
}
CONFIG_FILES = {
    "pyproject.toml", "setup.cfg", "tox.ini", "pytest.ini", "requirements.txt", "package.json", "tsconfig.json", "go.mod", "cargo.toml",
    "pipfile", "dockerfile", "compose.yaml", "compose.yml", "docker-compose.yml",
    "docker-compose.yaml", ".gitignore",
}
LANGUAGES = {
    ".py": "Python", ".pyi": "Python", ".ts": "TypeScript", ".tsx": "TypeScript",
    ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
    ".go": "Go", ".rs": "Rust", ".java": "Java", ".kt": "Kotlin", ".cs": "C#",
    ".rb": "Ruby", ".php": "PHP", ".swift": "Swift", ".cpp": "C++", ".c": "C", ".h": "C/C++",
    ".html": "HTML", ".css": "CSS", ".sql": "SQL",
}
DOC_EXTENSIONS = {".md", ".rst"}
SECRET_NAMES = {"credentials.json", "secrets.json", "secrets.py", "id_rsa", "id_ed25519", "token.json"}
SECRET_CONTENT = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|"
    r"sk-(?:proj-)?[A-Za-z0-9_-]{32,}|AKIA[A-Z0-9]{16})"
    r"|(?im:^\s*[\"']?[\w.-]*(?:password|passwd|secret|api[_-]?key|access[_-]?token)[\w.-]*[\"']?\s*[:=]\s*[\"'][^\"'\r\n]{8,}[\"'])"
)
MAX_FILES = 1_500
MAX_ENTRIES = 40_000
MAX_FILE_SIZE = 350_000
MAX_SOURCE = 15_000_000
MAX_ARCHIVE = 24_000_000
MAX_EXPANDED = 64_000_000


class IndexError(ValueError):
    """A repository could not be safely indexed."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


@dataclass
class Snapshot:
    name: str
    origin: str
    ref: str
    files: dict[str, str] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    skipped: int = 0
    total: int = 0
    readme_url: str | None = None
    readme_from_raw: bool = False
    commit: str | None = None

    def add(self, path: str, data: bytes) -> None:
        if len(data) > MAX_FILE_SIZE or self.total + len(data) > MAX_SOURCE or b"\0" in data:
            self.skipped += 1
            return
        try:
            encoding = tokenize.detect_encoding(io.BytesIO(data).readline)[0] if path.lower().endswith(".py") else "utf-8-sig"
            source = data.decode(encoding)
        except (SyntaxError, UnicodeError, LookupError):
            self.skipped += 1
            return
        if SECRET_CONTENT.search(source):
            self.skipped += 1
            return
        self.files[path] = source
        self.total += len(data)

    def check(self) -> Snapshot:
        if not self.files:
            raise IndexError("No supported source, documentation, or configuration files were found.")
        if self.skipped:
            self.warnings.append(f"{self.skipped} eligible files were skipped by size, encoding, or sensitive-content checks.")
        return self


def eligible(path: PurePosixPath) -> bool:
    name = path.name.lower()
    return (
        len(path.parts) <= 24
        and not any(part.lower() in SKIP_DIRS for part in path.parts[:-1])
        and not name.startswith((".env", "secrets.", "credentials."))
        and name not in SECRET_NAMES
        and (path.suffix.lower() in LANGUAGES or path.suffix.lower() in DOC_EXTENSIONS or name in CONFIG_FILES or name == "readme")
    )


def find_readme(files: dict[str, str]) -> str | None:
    locations = {".github": 0, ".": 1, "docs": 2}
    candidates = []
    for name in files:
        path = PurePosixPath(name)
        folder = path.parent.as_posix().lower()
        if path.name.lower() in {"readme", "readme.md", "readme.rst"} and folder in locations:
            candidates.append((locations[folder], path.suffix.lower() != ".md", name))
    return min(candidates)[2] if candidates else None


def is_link(path: Path) -> bool:
    info = path.lstat()
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & 0x400)


def local_snapshot(raw_path: str) -> Snapshot:
    raw_path = raw_path.strip()
    if len(raw_path) >= 2 and raw_path[0] == raw_path[-1] == '"':
        raw_path = raw_path[1:-1]
    original = Path(raw_path).expanduser()
    if not original.is_absolute() or (os.name == "nt" and not re.fullmatch(r"[A-Za-z]:", original.drive)):
        raise IndexError("Enter an absolute path on a local drive.")
    try:
        # Treat junctions and symlinks alike, including ancestors of the selected folder.
        if any(is_link(part) for part in (original, *original.parents)):
            raise IndexError("Choose a directory without symlinks or junctions in its path.")
        root = original.resolve(strict=True)
    except OSError as exc:
        raise RepositoryError("folder_missing", "Check that the local folder path exists and can be opened.", 404) from exc
    if not root.is_dir() or root == root.parent:
        raise IndexError("Choose a repository folder, rather than a file or drive root.")
    snapshot = Snapshot(root.name, str(root), "working tree")
    seen = 0
    for folder, dirs, files in os.walk(root, followlinks=False):
        parent = Path(folder)
        seen += len(dirs) + len(files)
        if seen > MAX_ENTRIES:
            snapshot.warnings.append("Directory scan reached its entry limit.")
            break
        dirs[:] = sorted(
            d for d in dirs if d.lower() not in SKIP_DIRS and not d.startswith(".")
            and len(parent.relative_to(root).parts) < 23 and _safe_child(parent / d, root)
        )
        for name in sorted(files):
            candidate = parent / name
            path = candidate.relative_to(root).as_posix()
            if not eligible(PurePosixPath(path)) or not _safe_child(candidate, root):
                continue
            if len(snapshot.files) >= MAX_FILES:
                snapshot.warnings.append(f"Index stopped at the {MAX_FILES:,}-file limit.")
                return snapshot.check()
            try:
                checked = candidate.lstat()
                if not stat.S_ISREG(checked.st_mode) or checked.st_size > MAX_FILE_SIZE:
                    snapshot.skipped += 1
                    continue
                with candidate.open("rb") as handle:
                    if not os.path.samestat(checked, os.fstat(handle.fileno())) or not _safe_child(candidate, root):
                        snapshot.skipped += 1
                        continue
                    snapshot.add(path, handle.read(MAX_FILE_SIZE + 1))
            except OSError:
                snapshot.skipped += 1
    return snapshot.check()


def _safe_child(path: Path, root: Path) -> bool:
    try:
        return not is_link(path) and path.resolve(strict=True).is_relative_to(root)
    except (OSError, RuntimeError):
        return False


class RepositoryError(IndexError):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


def github_target(url: str, ref: str) -> tuple[str, str, str]:
    if re.fullmatch(r"[\w.-]+/[\w.-]+/?", url):
        url = "https://github.com/" + url
    try:
        parsed = urlsplit(url.rstrip("/"))
    except ValueError as exc:
        raise RepositoryError("invalid_url", "Use a GitHub repository link in the form https://github.com/owner/repo.") from exc
    parts = parsed.path.strip("/").split("/")
    if parsed.scheme != "https" or parsed.netloc.lower() not in {"github.com", "www.github.com"} or len(parts) < 2:
        raise RepositoryError("invalid_url", "Use a GitHub repository link in the form https://github.com/owner/repo.")
    if len(parts) > 2:
        raise RepositoryError("invalid_url", "Open the repository’s main GitHub page and copy its URL. Enter a branch, tag, or commit separately.")
    owner, repo = parts
    repo = repo.removesuffix(".git")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}", owner) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", repo) or repo in {".", ".."}:
        raise RepositoryError("invalid_url", "The GitHub owner or repository name is invalid.")
    ref = ref.strip() or "HEAD"
    if (
        not re.fullmatch(r"[A-Za-z0-9_/.-]{1,120}", ref)
        or any(part in ("", ".", "..") for part in ref.split("/"))
        or ".." in ref or ref.startswith("-")
    ):
        raise RepositoryError("invalid_ref", "Enter a valid Git branch, tag, or commit.")
    return owner, repo, ref


def github_snapshot(url: str, ref: str = "") -> Snapshot:
    owner, repo, ref = github_target(url, ref)
    origin = f"https://github.com/{owner}/{repo}"
    archive = f"https://codeload.github.com/{owner}/{repo}/tar.gz/{quote(ref, safe='/')}"
    snapshot = Snapshot(repo, origin, ref)
    try:
        request = Request(archive, headers={"User-Agent": "Repovision", "Accept": "application/gzip"})
        # Fixed HTTPS origin. Reject redirects and do not send credentials or use environment proxies.
        with build_opener(NoRedirect(), ProxyHandler({})).open(request, timeout=12) as response:
            compressed = bytearray()
            deadline = time.monotonic() + 35
            while chunk := response.read1(128 * 1024):
                compressed.extend(chunk)
                if len(compressed) > MAX_ARCHIVE or time.monotonic() > deadline:
                    raise IndexError("The GitHub snapshot exceeded its download budget.")
        with gzip.GzipFile(fileobj=io.BytesIO(compressed)) as compressed_archive:
            expanded = compressed_archive.read(MAX_EXPANDED + 1)
        if len(expanded) > MAX_EXPANDED:
            raise IndexError("The GitHub snapshot exceeded its expanded size budget.")
        with tarfile.open(fileobj=io.BytesIO(expanded), mode="r:") as handle:
            commit = handle.pax_headers.get("comment", "")
            if re.fullmatch(r"[a-f0-9]{40}", commit):
                snapshot.commit = commit
            elif re.fullmatch(r"[a-f0-9]{40}", ref):
                snapshot.commit = ref
            for index, member in enumerate(handle):
                if index >= MAX_ENTRIES:
                    snapshot.warnings.append("Archive scan reached its entry limit.")
                    break
                name = PurePosixPath(member.name)
                if not member.isfile() or name.is_absolute() or len(name.parts) < 2 or ".." in name.parts or "\\" in member.name:
                    continue
                path = PurePosixPath(*name.parts[1:])
                if not eligible(path):
                    continue
                if len(snapshot.files) >= MAX_FILES:
                    snapshot.warnings.append(f"Index stopped at the {MAX_FILES:,}-file limit.")
                    break
                if member.size > MAX_FILE_SIZE:
                    snapshot.skipped += 1
                    continue
                if content := handle.extractfile(member):
                    with content:
                        snapshot.add(path.as_posix(), content.read(MAX_FILE_SIZE + 1))
    except HTTPError as exc:
        if exc.code == 404:
            raise RepositoryError("repo_missing", "Check the owner, repository name, and revision. GitHub can also return 404 for private repositories.", 404) from exc
        raise RepositoryError("repo_unavailable", "GitHub could not provide this repository. Check the link or try again shortly.", 502) from exc
    except (URLError, OSError, tarfile.TarError, EOFError) as exc:
        raise RepositoryError("repo_unavailable", "Could not download the repository. Check your connection and try again.", 502) from exc
    readme = find_readme(snapshot.files)
    if readme:
        raw_ref = snapshot.commit or ref
        raw_url = f"https://raw.githubusercontent.com/{owner}/{repo}/{quote(raw_ref, safe='/')}/{quote(readme, safe='/')}"
        snapshot.readme_url = raw_url
        try:
            request = Request(raw_url, headers={"User-Agent": "Repovision"})
            with build_opener(NoRedirect(), ProxyHandler({})).open(request, timeout=4) as response:
                raw = response.read(MAX_FILE_SIZE + 1)
            if len(raw) <= MAX_FILE_SIZE:
                text = raw.decode("utf-8-sig")
                # Keep the repository snapshot authoritative if a mutable ref moved.
                if text == snapshot.files[readme]:
                    snapshot.files[readme] = text
                    snapshot.readme_from_raw = True
        except (OSError, URLError, UnicodeError):
            pass
    return snapshot.check()
