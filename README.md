<p><img src="docs/assets/portfolio-mark.svg" width="76" alt="Repovision logo"></p>

# Repovision

**See your entire codebase.**

Repovision is a local, read-only workspace for understanding repositories. It indexes source files across common languages and resolves Python symbols and dependencies. It builds a graph from source and uses that graph for search, call-flow exploration, and potential change-impact analysis.

<a href="https://pranav-teja-aluvala.github.io/Repovision/"><img src="docs/assets/open-showcase.svg" width="178" alt="Explore showcase"></a> <a href="https://github.com/Pranav-Teja-Aluvala/Repovision/releases/tag/v0.3.0"><img src="docs/assets/get-release.svg" width="178" alt="Download v0.3.0"></a>

## Screenshots

![Repovision homepage with the updated mark and repository import options](docs/assets/local-preview.jpg)

| Architecture Tour | Interview Rehearsal |
| --- | --- |
| ![Architecture Tour tracing the Waypoint route handler with the source open](docs/assets/architecture-tour.webp) | ![Interview Rehearsal showing talking points and their source citation](docs/assets/interview-rehearsal.webp) |

## How it works

**Architecture**

![Source snapshot, Python AST, graph, API, and browser](docs/assets/architecture.png)

**Repository walkthrough**

![From repository import to source inspection and interview preparation](docs/assets/walkthrough.png)

**Offline question answering**

![Evidence selection, ranking, extraction, and citation](docs/assets/evidence.png)

## Start on Windows

Requires Python 3.11 or newer and Node.js 22.12 or newer.

```powershell
# Run from the Repovision project folder.
.\start.ps1
```

Open [the local workspace](http://127.0.0.1:8765/). Paste a public GitHub URL, open a local folder, or choose **Try the Waypoint sample**. GitHub imports accept an optional branch, tag, or commit.

Run `.\start.ps1 -Setup` to refresh dependencies and rebuild after source changes. The launcher serves the API and built frontend from one loopback address.

## Explore

- **Overview** extracts the project description and documented setup commands. For GitHub imports, **Raw README** opens the source at the indexed commit when available.
- **Interview prep** provides practice questions with source-backed talking points. **Copy practice notes** includes the source paths and line numbers.
- In the **Code map**, select **Structure**, **Dependencies**, **Call paths**, or **Complexity**.
- **Structure** opens one level of files and symbols at a time. Switch to **Full graph** to see connections across the repository.
- **Review** compares two Git branches, tags, or commit SHAs and traces potential dependents from changed Python symbols. Open the Waypoint sample to try the bundled comparison, or compare a public GitHub project or the root of a local Git repository. Comparing another pair replaces the previous review. The review covers indexed source and does not run tests.
- **Tour** walks through inferred calls from an indexed entry point, with a focused path and source preview at each stop.
- **Interview rehearsal** presents one prompt at a time. Draft an answer, reveal the talking points and sources, then practice the follow-up. Review can start a rehearsal with a prompt about the selected change.
- **Search code** finds files and symbols by name or path. Press `/` to open the search field.
- **Dependencies** traverses outgoing dependencies or incoming potential dependents from the current node. Set the depth to explore beyond direct relationships.
- **Call paths** follows statically inferred calls. Select `POST /routes` in the sample to trace from the endpoint into the planner.
- **Complexity** compares Python functions by AST branch complexity or indexed relationship count.
- **Ask a question** lets you use offline Hugging Face models, generate a source-linked brief through Gemini or OpenAI, exchange a prepared prompt and reply with ChatGPT, or investigate a question with Ollama.

## Choose an AI source

Prepared questions open source-backed answers immediately. For custom generation, the app looks up relevant symbols, follows nearby code connections, and checks the response citations against its source excerpts.

- **Hugging Face.** Select Hugging Face and download the pretrained CPU models (about 109 MB) when prompted. [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2) ranks source passages and [TinyRoBERTa](https://huggingface.co/onnx-community/tinyroberta-squad2-ONNX) extracts a cited answer. The models work offline after download and use the existing index.
- **Gemini.** Select Gemini under **Ask a question** and add a Google AI Studio key, or set GEMINI_API_KEY on the server. Gemini 3.1 Flash-Lite is the default. Free-tier availability and quota depend on your Google project. Set REPOVISION_GEMINI_MODEL to change the model.
- **OpenAI API.** Add a key under **Ask a question** or set the server environment variable OPENAI_API_KEY. **Generate brief and answers** sends selected README and source excerpts to OpenAI. The API account is billed separately. Set REPOVISION_OPENAI_MODEL on the server to change the default model.
- **ChatGPT app.** Prepare and review a prompt, paste it into ChatGPT, and paste the JSON reply back into Repovision. The app checks that the reply matches the repository and cites the source IDs in the prompt.
- **Ollama.** Use a local model for individual repository questions.

## Enable local AI

Install and start [Ollama for Windows](https://docs.ollama.com/windows), then run:

```powershell
ollama pull qwen3:4b
```

In Repovision, open **Ask a question** and select **Check again** if needed. To use another local tool-capable model, set `$env:REPOVISION_MODEL` before launching Repovision. The app uses the Ollama service at `127.0.0.1:11434`.

## Export a graph from the terminal

```powershell
Set-Location backend
& ..\.venv\Scripts\python.exe -m repovision index ..\examples\waypoint --output waypoint-graph.json
& ..\.venv\Scripts\python.exe -m repovision index https://github.com/pallets/itsdangerous --ref 2.2.0 --output itsdangerous-graph.json
```

## Verify

```powershell
# Run from the Repovision project folder.
& .\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
Push-Location backend
& ..\.venv\Scripts\python.exe -m pytest -q
Pop-Location
Push-Location frontend
npm run build
Pop-Location
```

See [architecture and scope](docs/architecture.md) for graph semantics, indexing limits, and the phased roadmap.
While Repovision is running, the [local API reference](http://127.0.0.1:8765/docs) lists the routes and links to the OpenAPI schema.

## Build notes

**Stack:** React 19, TypeScript, Vite, D3, Python, FastAPI and NetworkX.

### Opening a repository

I built Repovision to help me get oriented in a codebase. It opens a local folder, a public GitHub ref, or the bundled Waypoint example, then loads a size-limited snapshot into memory. The overview pulls its description and setup instructions from the README when available, with manifest metadata as a fallback for the description.

```mermaid
flowchart TD
  A["Public GitHub ref"] --> C["Bounded source snapshot"]
  B["Local folder"] --> C
  C --> D["File inventory and Python AST"]
  D --> F["NetworkX evidence graph"]
  F --> G["FastAPI query endpoints"]
  G --> I["React explorer and D3 code map"]
  G --> J["Overview and interview prep"]
```

The shared evidence graph supplies both the code map and source-linked explanations.

### Finding the connections

I walk Python syntax trees to find definitions, imports, calls, and supported route decorators. FastAPI serves that shared NetworkX graph to the React workspace, where I use D3 for the code map. Non-Python files are still browsable, and dynamic calls can leave gaps in the Python graph.

```mermaid
flowchart TD
  A["Indexed Python file"] --> B["AST analysis"]
  B --> C["Classes, functions and methods"]
  B --> D["Imports and call expressions"]
  C --> E["Known modules and lexical bindings"]
  D --> E
  E --> F{"Reference resolves?"}
  F -->|Yes| G["Graph relationship"]
  F -->|No| H["Unresolved reference in inspector"]
```

Static analysis adds resolvable relationships and keeps unresolved references visible.

### Answering with a source line

In local Q&A, MiniLM ranks relevant passages and TinyRoBERTa tries to pull an answer from them. When it finds evidence, I show the source file and line so you can check it yourself. If the evidence falls short, Repovision says so.

```mermaid
flowchart TD
  A["Question and active index"] --> B["Candidate source passages"]
  B --> C["MiniLM ranks passages"]
  C --> D["TinyRoBERTa extracts a span"]
  D --> E{"Supported passage?"}
  E -->|Yes| F["Answer and source file line"]
  E -->|No| G["No supported passage"]
```

The local pipeline returns a supported source span and its line number, or reports insufficient evidence.
