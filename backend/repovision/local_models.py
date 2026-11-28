"""Run pretrained semantic retrieval and extractive question answering on CPU."""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import TYPE_CHECKING
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from .repo_ai import ModelError, packet

if TYPE_CHECKING:
    from .graph import CodeGraph

CACHE = Path(__file__).resolve().parents[2] / ".models"
_MODEL_LOCK = Lock()


@dataclass(frozen=True)
class Artifact:
    model: str
    version: str
    remote_name: str
    local_name: str
    size: int
    sha256: str

    @property
    def path(self) -> Path:
        return CACHE / self.local_name

    @property
    def url(self) -> str:
        return f"https://huggingface.co/{self.model}/resolve/{self.version}/{self.remote_name}"


_MINILM_REV = "751bff37182d3f1213fa05d7196b954e230abad9"
_READER_REV = "7c9f69b7e6228375169a4553bcfa6639152e3a69"
_MINILM = "Xenova/all-MiniLM-L6-v2"
_READER = "onnx-community/tinyroberta-squad2-ONNX"
ARTIFACTS = (
    Artifact(_MINILM, _MINILM_REV, "tokenizer.json", "minilm/tokenizer.json", 711661,
             "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"),
    Artifact(_MINILM, _MINILM_REV, "onnx/model_quantized.onnx", "minilm/model.onnx", 22972370,
             "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"),
    Artifact(_READER, _READER_REV, "tokenizer.json", "tinyroberta/tokenizer.json", 3558647,
             "7b62d797c95d1563d3467f48daad0eca3e150f2d587e7e687b557c9ef1b25473"),
    Artifact(_READER, _READER_REV, "onnx/model_quantized.onnx", "tinyroberta/model.onnx", 82141214,
             "4db70e7a019e32bf652fb9d30a5c24d18b6949fae2f1dd00d9fe6d43052b77cd"),
)
LABEL = "Local MiniLM + TinyRoBERTa"


class ModelRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urlsplit(newurl)
        host = parsed.hostname or ""
        if parsed.scheme == "https" and not parsed.username and (
            host == "huggingface.co" or host.endswith((".huggingface.co", ".hf.co"))
        ):
            return super().redirect_request(req, fp, code, msg, headers, newurl)
        return None


def status() -> dict:
    ready = all(item.path.is_file() and item.path.stat().st_size == item.size for item in ARTIFACTS)
    return {"ready": ready, "download_bytes": sum(item.size for item in ARTIFACTS), "model": LABEL}


def valid(item: Artifact) -> bool:
    if not item.path.is_file() or item.path.stat().st_size != item.size:
        return False
    with item.path.open("rb") as source:
        digest = sha256()
        while block := source.read(256 * 1024):
            digest.update(block)
    return digest.hexdigest() == item.sha256


def download(item: Artifact) -> None:
    target = item.path
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".part")
    received = 0
    checksum = sha256()
    deadline = monotonic() + 195
    try:
        request = Request(item.url, headers={"User-Agent": "Repovision/0.1"})
        with build_opener(ModelRedirect(), ProxyHandler({})).open(request, timeout=25) as source, partial.open("wb") as output:
            while block := source.read1(256 * 1024):
                received += len(block)
                if received > item.size or monotonic() > deadline:
                    raise ModelError("The model download exceeded its limit. Try again.")
                checksum.update(block)
                output.write(block)
        if received != item.size or checksum.hexdigest() != item.sha256:
            raise ModelError("The downloaded model did not match the pinned Hugging Face artifact. Try again.")
        partial.replace(target)
    except (OSError, URLError) as exc:
        raise ModelError("Could not download the local models from Hugging Face. Check your connection and try again.") from exc
    finally:
        partial.unlink(missing_ok=True)


def setup() -> dict:
    if not _MODEL_LOCK.acquire(blocking=False):
        raise ModelError("The local models are already busy. Try again in a moment.", 409)
    try:
        for item in ARTIFACTS:
            if not valid(item):
                download(item)
        sessions()
        return status()
    finally:
        _MODEL_LOCK.release()


@dataclass(frozen=True)
class Passage:
    path: str
    line: int
    node: str | None
    text: str


def passages(graph: CodeGraph, question: str) -> list[Passage]:
    selected = packet(graph, question)
    result: dict[tuple[str, int], Passage] = {}
    for item in selected.values():
        rows = str(item["text"]).splitlines()
        start = 0
        while start < len(rows) and len(result) < 80:
            if not rows[start].strip():
                start += 1
                continue
            end = min(start + 12, len(rows))
            split = next((index for index in range(start + 1, end) if not rows[index].strip()), end)
            text = "\n".join(rows[start:split])[:1800]
            line = item["line"] + start
            if len(text.strip()) >= 22:
                result.setdefault((item["path"], line), Passage(item["path"], line, item["node"], text))
            start = split
    return list(result.values())


@lru_cache(maxsize=1)
def sessions():
    try:
        import onnxruntime as ort
        from tokenizers import Tokenizer
    except ImportError as exc:
        raise ModelError("The local model runtime is missing. Run start.ps1 -Setup, then reopen Repovision.", 503) from exc
    if not all(valid(item) for item in ARTIFACTS):
        raise ModelError("Download the local models before asking a question.", 409)

    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    options.log_severity_level = 3

    def load(name: str, max_length: int, pad: str):
        directory = CACHE / name
        tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        tokenizer.enable_truncation(max_length=max_length, strategy="only_second" if name == "tinyroberta" else "longest_first")
        if name == "minilm":
            tokenizer.enable_padding(pad_id=tokenizer.token_to_id(pad), pad_token=pad)
        model = ort.InferenceSession(str(directory / "model.onnx"), options, providers=["CPUExecutionProvider"])
        return tokenizer, model

    return load("minilm", 256, "[PAD]"), load("tinyroberta", 384, "<pad>")


def model_feed(model, encoded, np):
    fields = {
        "input_ids": np.asarray([row.ids for row in encoded], dtype=np.int64),
        "attention_mask": np.asarray([row.attention_mask for row in encoded], dtype=np.int64),
        "token_type_ids": np.asarray([row.type_ids for row in encoded], dtype=np.int64),
    }
    return {item.name: fields[item.name] for item in model.get_inputs()}


def embed(runtime, texts: list[str], np):
    tokenizer, model = runtime
    vectors = []
    for start in range(0, len(texts), 12):
        data = model_feed(model, tokenizer.encode_batch(texts[start:start + 12]), np)
        output = model.run(None, data)[0]
        if output.ndim == 3:
            mask = data["attention_mask"][..., None]
            output = (output * mask).sum(axis=1) / mask.sum(axis=1).clip(min=1)
        vectors.append(output / np.linalg.norm(output, axis=1, keepdims=True).clip(min=1e-9))
    return np.concatenate(vectors)


def extract(reader, question: str, source: str, np) -> tuple[float, int, int] | None:
    tokenizer, model = reader
    encoded = tokenizer.encode(question[:90], source)
    outputs = dict(zip([item.name for item in model.get_outputs()], model.run(None, model_feed(model, [encoded], np)), strict=True))
    starts, ends = outputs["start_logits"][0], outputs["end_logits"][0]
    context = np.asarray([i for i, seq in enumerate(encoded.sequence_ids) if seq == 1 and encoded.offsets[i][1] > encoded.offsets[i][0]])
    if not len(context):
        return None
    best_start = context[np.argsort(starts[context])[-12:]]
    best_end = context[np.argsort(ends[context])[-12:]]
    candidates = [
        (float(starts[a] + ends[b] - starts[0] - ends[0]), encoded.offsets[a][0], encoded.offsets[b][1])
        for a in best_start for b in best_end
        if 0 <= b - a < 40 and 0 < encoded.offsets[b][1] - encoded.offsets[a][0] <= 360
    ]
    return max(candidates, default=None)


def answer(graph: CodeGraph, question: str) -> dict:
    if not _MODEL_LOCK.acquire(blocking=False):
        raise ModelError("The local models are already busy. Try again in a moment.", 409)
    try:
        embedding, reader = sessions()
        import numpy as np

        candidates = passages(graph, question)
        picks = []
        if candidates:
            vectors = embed(embedding, [question, *(f"{part.path}\n{part.text}" for part in candidates)], np)
            relevance = vectors[1:] @ vectors[0]
            for index in np.argsort(relevance)[-6:][::-1]:
                part = candidates[int(index)]
                score = float(relevance[index])
                if score < .20:
                    continue
                span = extract(reader, question, part.text, np)
                if span and span[0] > .6:
                    margin, start, end = span
                    picks.append((margin + 7 * score, part, start, end))
        if not picks:
            return {"answer": "The local models did not find a supported passage. Try naming a file, symbol, or specific behavior.",
                    "citations": {}, "events": [], "model": LABEL}
        _, part, start, end = max(picks, key=lambda item: item[0])
        text = part.text[start:end].strip()
        return {
            "answer": text,
            "citations": {"E1": {"path": part.path, "line": part.line + part.text.count("\n", 0, start), "node": part.node}},
            "events": [],
            "model": LABEL,
        }
    finally:
        _MODEL_LOCK.release()