"""Local FastAPI service for the Repovision workspace."""

from __future__ import annotations

from collections import OrderedDict
from contextlib import asynccontextmanager
from html import escape
from pathlib import Path
from threading import Lock
from typing import Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, SecretStr
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import local_models
from .briefing import build_briefing
from .explain import annotate
from .github import GitHubClient
from .graph import CodeGraph
from .ingest import IndexError, RepositoryError, github_snapshot, local_snapshot
from .investigation import InvestigationError, investigate, model_status
from .repo_ai import ModelError, Provider, answer_question, chatgpt_prompt, generate_brief, import_brief, provider

from .review import compare, revisions

PROJECT = Path(__file__).resolve().parents[2]
ALLOWED_ORIGINS = {"http://127.0.0.1:8765", "http://localhost:8765", "http://127.0.0.1:5173", "http://localhost:5173"}
indexes: OrderedDict[str, CodeGraph] = OrderedDict()
review_indexes: dict[str, CodeGraph] = {}
index_lock = Lock()
investigation_lock = Lock()
cloud_lock = Lock()
cache_lock = Lock()
github = GitHubClient()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    indexes["sample"] = CodeGraph(local_snapshot(str(PROJECT / "examples" / "waypoint")))
    yield
    indexes.clear()
    review_indexes.clear()


app = FastAPI(title="Repovision", version="0.3.0", lifespan=lifespan, docs_url=None, redoc_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.middleware("http")
async def check_origin(request: Request, call_next):
    origin = request.headers.get("origin")
    own_origin = f'{request.url.scheme}://{request.url.netloc}'
    if request.url.path.startswith("/api/") and origin and origin != own_origin and origin not in ALLOWED_ORIGINS:
        return JSONResponse({"detail": "This workspace accepts requests from its local origin."}, status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    return response


class IndexRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    source: Literal["github", "local"]
    location: str = Field(min_length=1, max_length=700)
    ref: str = Field(default="", max_length=120)


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    question: str = Field(min_length=2, max_length=1_400)
    node: str | None = Field(default=None, max_length=700)


class CloudCredentials(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True, str_strip_whitespace=True)
    api_key: SecretStr | None = Field(default=None, max_length=512)
    provider: Provider = "openai"

    def key(self) -> str | None:
        return self.api_key.get_secret_value() if self.api_key else None


class CloudQuestion(CloudCredentials):
    question: str = Field(min_length=2, max_length=1400)


class ChatGPTReply(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    response: str = Field(min_length=2, max_length=30_000)


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, exc: RequestValidationError):
    details = []
    for error in exc.errors():
        location = error["loc"][:1] if error["type"] == "extra_forbidden" else error["loc"]
        details.append({"loc": list(location), "msg": error["msg"], "type": error["type"]})
    return JSONResponse({"detail": details}, status_code=422)


def get_graph(repo_id: str) -> CodeGraph:
    with cache_lock:
        if repo_id in review_indexes:
            return review_indexes[repo_id]
        graph = indexes.get(repo_id)
        if graph is None:
            raise HTTPException(404, {"code": "index_expired", "message": "This index is no longer available. Open the repository again to continue."})
        indexes.move_to_end(repo_id)
        return graph


def get_node(repo_id: str, node: str) -> CodeGraph:
    graph = get_graph(repo_id)
    if node not in graph.nodes:
        raise HTTPException(404, "This node is not in the selected repository.")
    return graph


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/repositories", status_code=201)
def create_index(request: IndexRequest):
    if not index_lock.acquire(blocking=False):
        raise HTTPException(409, "An index is already running. Try again once it finishes.")
    try:
        snapshot = github_snapshot(request.location, request.ref) if request.source == "github" else local_snapshot(request.location)
        graph = CodeGraph(snapshot)
        repo_id = uuid4().hex
        with cache_lock:
            indexes[repo_id] = graph
            while len(indexes) > 3:
                oldest = next(key for key in indexes if key != "sample")
                indexes.pop(oldest)
        return {"id": repo_id, **graph.data()}
    except RepositoryError as exc:
        raise HTTPException(exc.status, {"code": exc.code, "message": str(exc)}) from exc
    except (IndexError, OSError) as exc:
        raise HTTPException(400, str(exc) if isinstance(exc, IndexError) else "The repository could not be read.") from exc
    finally:
        index_lock.release()


@app.get("/api/repositories/{repo_id}")
def get_index(repo_id: str):
    return {"id": repo_id, **get_graph(repo_id).data()}


class CompareRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    base: str = Field(default="", max_length=120)
    head: str = Field(default="", max_length=120)
    original: IndexRequest | None = None


@app.post("/api/repositories/{repo_id}/compare")
def compare_revisions(repo_id: str, request: CompareRequest):
    graph = get_graph(repo_id)
    demo = repo_id == "sample" and not request.base and not request.head
    if not demo and not request.original and (not request.base or not request.head):
        raise HTTPException(400, "Enter both a base revision and a head revision.")
    if not index_lock.acquire(blocking=False):
        raise HTTPException(409, "An index is already running. Try again once it finishes.")
    try:
        if request.original:
            original = request.original
            base = (github_snapshot(original.location, original.ref) if original.source == "github"
                    else local_snapshot(original.location))
            before, after = CodeGraph(base), graph
        else:
            base, head = revisions(graph, demo, request.base, request.head)
            before, after = CodeGraph(base), CodeGraph(head)
        changes = compare(before, after)
        base_id, head_id = uuid4().hex, uuid4().hex
        with cache_lock:
            review_indexes.clear()
            review_indexes.update({base_id: before, head_id: after})
        return {"base": {"id": base_id, **before.data()}, "head": {"id": head_id, **after.data()}, "changes": changes}
    except RepositoryError as exc:
        raise HTTPException(exc.status, {"code": exc.code, "message": str(exc)}) from exc
    except (IndexError, OSError) as exc:
        raise HTTPException(400, str(exc) if isinstance(exc, IndexError) else "The revision could not be read.") from exc
    finally:
        index_lock.release()


@app.get("/api/repositories/{repo_id}/briefing")
def briefing(repo_id: str):
    return build_briefing(get_graph(repo_id))


@app.get("/api/repositories/{repo_id}/github")
def github_activity(repo_id: str, path: str | None = Query(default=None, min_length=1, max_length=1024)):
    """Read GitHub activity at the indexed commit, optionally scoped to an indexed file."""
    graph = get_graph(repo_id)
    try:
        return github.activity(graph.snapshot, path)
    except RepositoryError as exc:
        raise HTTPException(exc.status, {"code": exc.code, "message": str(exc)}) from exc


@app.get("/api/repositories/{repo_id}/search")
def search(repo_id: str, q: str = Query(min_length=1, max_length=180)):
    return get_graph(repo_id).search(q)


@app.get("/api/repositories/{repo_id}/node")
def node_detail(repo_id: str, node: str = Query(max_length=700)):
    return get_node(repo_id, node).detail(node)


@app.get("/api/repositories/{repo_id}/source")
def source(repo_id: str, node: str = Query(max_length=700), start: int | None = Query(default=None, ge=1),
           limit: int = Query(default=100, ge=1, le=160), explain: bool = False):
    graph = get_node(repo_id, node)
    window = graph.source(node, start, limit)
    if explain:
        window["notes"] = annotate(graph, window) if window["lines"] else []
        # The browser needs the enclosing syntax tree even for a long component.
        if window["path"].lower().endswith((".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs")):
            window["script"] = graph.snapshot.files[window["path"]]
    return window


@app.get("/api/repositories/{repo_id}/neighborhood")
def neighborhood(repo_id: str, node: str = Query(max_length=700), direction: Literal["incoming", "outgoing"] = "outgoing", depth: int = Query(default=3, ge=1, le=6), trace: bool = False, include_endpoints: bool = False):
    return get_node(repo_id, node).neighborhood(node, direction, depth, trace=trace, include_endpoints=include_endpoints)


@app.get("/api/model")
def ollama_status():
    return model_status()


@app.get("/api/ai/local-models")
def local_model_status():
    return local_models.status()


@app.post("/api/ai/local-models")
def prepare_local_models():
    try:
        return local_models.setup()
    except ModelError as exc:
        raise HTTPException(exc.status, str(exc)) from exc


@app.post("/api/repositories/{repo_id}/ai/local-ask")
def ask_local(repo_id: str, request: Question):
    try:
        return local_models.answer(get_graph(repo_id), request.question)
    except ModelError as exc:
        raise HTTPException(exc.status, str(exc)) from exc


@app.get("/api/ai/provider")
def cloud_provider(source: Provider = "openai"):
    return provider(source)


@app.get("/api/repositories/{repo_id}/ai/prompt")
def prepare_chatgpt_prompt(repo_id: str):
    try:
        return chatgpt_prompt(get_graph(repo_id))
    except ModelError as exc:
        raise HTTPException(exc.status, str(exc)) from exc


@app.post("/api/repositories/{repo_id}/ai/import")
def import_chatgpt_reply(repo_id: str, request: ChatGPTReply):
    try:
        return import_brief(get_graph(repo_id), request.response)
    except ModelError as exc:
        raise HTTPException(exc.status, str(exc)) from exc


def run_cloud(operation, *args):
    if not cloud_lock.acquire(blocking=False):
        raise HTTPException(409, "Another model request is running. Try again when it finishes.")
    try:
        return operation(*args)
    except ModelError as exc:
        raise HTTPException(exc.status, str(exc)) from exc
    finally:
        cloud_lock.release()


@app.post("/api/repositories/{repo_id}/ai/brief")
def create_ai_brief(repo_id: str, request: CloudCredentials):
    return run_cloud(generate_brief, get_graph(repo_id), request.key(), request.provider)


@app.post("/api/repositories/{repo_id}/ai/ask")
def ask_cloud(repo_id: str, request: CloudQuestion):
    return run_cloud(answer_question, get_graph(repo_id), request.key(), request.question, request.provider)


@app.post("/api/repositories/{repo_id}/investigate")
def ask(repo_id: str, request: Question):
    graph = get_graph(repo_id)
    if not investigation_lock.acquire(blocking=False):
        raise HTTPException(409, "An investigation is already running.")
    try:
        model = model_status()
        if not model["ready"]:
            raise HTTPException(503, f"Start Ollama locally and install the configured model ({model['model']}) to investigate.")
        return investigate(graph, request.question, request.node)
    except InvestigationError as exc:
        raise HTTPException(503, str(exc)) from exc
    finally:
        investigation_lock.release()


DIST = PROJECT / "frontend" / "dist"
if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/", include_in_schema=False)
def workspace():
    if (DIST / "index.html").is_file():
        return FileResponse(DIST / "index.html")
    return JSONResponse({"detail": "Build the frontend with npm run build, or use the Vite dev server."}, status_code=503)


@app.get("/docs", include_in_schema=False, response_class=HTMLResponse)
def api_reference():
    rows = "".join(
        f"<li><b>{escape(method.upper())}</b> <code>{escape(path)}</code><p>{escape(operation['summary'])}</p></li>"
        for path, operations in app.openapi()["paths"].items()
        for method, operation in operations.items()
    )
    return (
        '<!doctype html><html lang="en"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<title>API reference · Repovision</title>'
        '<style>body{margin:2rem auto;padding:0 1rem;max-width:46rem;font:1rem/1.5 system-ui;'
        'color:#213349;background:#f7f9fc}li{padding:.75rem 0;border-bottom:1px solid #ccd6e4}'
        'ol{padding:0;list-style:none}p{margin:.25rem 0}b{color:#174f9e;margin-right:.5rem}'
        'code{overflow-wrap:anywhere}a{color:#174f9e}</style>'
        '<main><h1>Repovision API reference</h1>'
        '<p><a href="/openapi.json">OpenAPI schema</a> · <a href="/">Back to the workspace</a></p>'
        f"<ol>{rows}</ol></main></html>"
    )


@app.get("/redoc", include_in_schema=False)
def legacy_reference():
    return RedirectResponse("/docs", status_code=308)


@app.exception_handler(404)
async def page_not_found(request: Request, exc: StarletteHTTPException):
    if exc.detail != "Not Found":
        return await http_exception_handler(request, exc)
    path = request.url.path
    if path == "/api" or path.startswith("/api/"):
        return JSONResponse({"detail": "This API route was not found."}, status_code=404)
    if request.method == "GET" and not path.startswith("/assets/") and "text/html" in request.headers.get("accept", "") and (DIST / "index.html").is_file():
        return FileResponse(DIST / "index.html", status_code=404)
    return JSONResponse({"detail": "Page not found."}, status_code=404)
