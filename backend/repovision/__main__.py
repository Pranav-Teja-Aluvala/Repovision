"""Index a repository in the terminal or launch the local workspace."""

import argparse
import json
from pathlib import Path

import uvicorn

from .api import app
from .graph import CodeGraph
from .ingest import IndexError, github_snapshot, local_snapshot


def main() -> None:
    parser = argparse.ArgumentParser(prog="repovision")
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int, default=8765)
    index = commands.add_parser("index")
    index.add_argument("location")
    index.add_argument("--ref", default="")
    index.add_argument("--output", type=Path)
    options = parser.parse_args()
    if options.command == "serve":
        uvicorn.run(app, host="127.0.0.1", port=options.port)
        return
    try:
        snapshot = (
            github_snapshot(options.location, options.ref)
            if options.location.startswith(("https://", "http://"))
            else local_snapshot(str(Path(options.location).absolute()))
        )
    except IndexError as exc:
        parser.error(str(exc))
    data = json.dumps(CodeGraph(snapshot).data(), indent=2, ensure_ascii=True)
    if options.output:
        options.output.write_text(data + "\n", encoding="utf-8")
    else:
        print(data)


if __name__ == "__main__":
    main()
