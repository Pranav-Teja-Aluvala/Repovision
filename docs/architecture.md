# Repovision architecture

[Back to the README](../README.md)

**Stack** · React, TypeScript, Vite, D3, Python, FastAPI, NetworkX.

## Build notes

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

### GitHub activity

Enter a public GitHub URL or `owner/repo`. Repovision keeps the commit ID from the source archive. The [GitHub client](../backend/repovision/github.py) makes read-only REST requests to `api.github.com` without a token.

| Action | GitHub API request |
| --- | --- |
| Open Overview | [Get a repository](https://docs.github.com/en/rest/repos/repos#get-a-repository) for the default branch, stars and forks |
| Browse recent activity | [List commits](https://docs.github.com/en/rest/commits/commits#list-commits) with `sha` set to the snapshot commit and `per_page=30` |
| Open History in the file inspector | List commits with the same `sha` and the selected indexed `path` |

**Review commit** compares a commit to its first parent. An initial commit has no parent. GitHub supplies the history, while the local indexer compares the two revisions. The workspace can still show indexed files when GitHub throttles activity requests.

The local route `GET /api/repositories/{id}/github` accepts an optional indexed file path. GitHub receives the public repository name, commit and any selected path. The server keeps normalized results for five minutes. It discards raw author emails, signatures and message bodies. The bundled sample and local folders use no GitHub API requests.

For a quick check, open `Pranav-Teja-Aluvala/Repovision`, select **Review commit** on a recent change and compare the two revision fields to the commit and first parent on GitHub. For help with an import, see [project support](../.github/SUPPORT.md).

### Follow a feature

Open **Overview → Start reading** for a suggested place to begin. For Python projects with resolved calls, the path starts with a detected handler or a highlighted symbol and follows up to three distinct calls. At a branch it favors the callee with more outgoing calls. This gives one possible reading order. Runtime branches, dispatch and side effects can change what actually happens.

The **Definition** view shows documented purpose when present, parameters, selected steps, return values and errors. Select a step to highlight its source. Use **Next** to stay on the suggested path or follow a caller or callee and return with the back arrow. The definition menu jumps within the file. Use **Line** to inspect a single statement.

### Original vs copy

Open the copy first. Choose **Review → Original vs copy**, then supply a local folder or a public GitHub project and optionally a revision. When GitHub reports a fork, its activity panel can prefill the original repository. Repovision compares the open snapshot and original by indexed path and text. It needs no shared Git history. The counts describe the two snapshots and do not establish who wrote a change or whether AI was involved. A rename can appear as a removal and addition. An excerpt shows selected edits. Use **Read original** and **Read copy** to inspect each available version.

### Reading a line

Click **Read line by line** on the home screen to open the sample at a call inside `plan_route`. Select any source line in the inspector, a review, a tour stop or a rehearsal. Use ↑ and ↓ to step through a file. Enter a line number and press Enter to jump. Follow a definition, then use the back arrow to return to the previous file and line. Esc closes the reader.

The reader requests a window of up to 120 lines with `explain=true` on the existing source endpoint. [Line notes](../backend/repovision/explain.py) use Python syntax trees for successfully indexed files. The analysis considers enclosing definitions and multiline statements even when they begin before the visible window. Links come from the graph's source evidence. An inferred call can resolve differently at runtime.

JavaScript, TypeScript and JSX use a [Lezer parser](../frontend/src/scriptNotes.ts) loaded locally on demand. It parses the complete indexed script to find definitions that extend beyond the visible lines. It recognizes named functions, methods, classes, variable-bound arrows, JSX and common React hooks. Direct same-file calls are inferred by name when a unique match exists. Other script imports and dynamic calls can be missing. Other formats and unparsed lines use simpler rules, and unfamiliar syntax is marked as such. The reader neither runs the code nor sends source to a model.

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

### Reviewing a change

I wanted to know where to look after a change. Review compares two Git revisions and lets me trace potential dependents from a changed Python symbol. Focus keeps the relevant paths in view, and the evidence links take me to the source. In the bundled Waypoint example, I can trace a planner change back to POST /routes. Those paths are leads for review. Test results are a separate check.

### Walking the code and rehearsing an answer

Tour walks inferred Python calls from an entry point and shows the source at each stop. Interview rehearsal gives me one question at a time. I can draft an answer, reveal the talking points, check the cited lines, and try the follow-up. Review can also start a rehearsal about the change I’m looking at.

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

## Index and application

The indexer reads files as data. The overview excerpts project descriptions and setup commands from the selected README, with a manifest description as a fallback. GitHub README links use the archived commit when available, and the raw response is accepted only if it matches the snapshot. Interview practice combines that documentation with graph facts and source locations. Language detection and source previews cover common text formats, with AST relationships currently available for Python. GitHub imports read a bounded archive directly from GitHub’s codeload service and keep eligible files in memory. The graph and source snapshot share a lifecycle, so SQL storage and a graph database are unnecessary at this scale.

The Python parser indexes directories, files, classes, functions, methods, supported endpoints, and external import roots. Import resolution matches known source modules and symbols. Local calls resolve through supported lexical bindings and explicit class members. Dynamic dispatch, reflection, re-exports, runtime assignments, and framework wiring can leave gaps. Simple FastAPI and Flask decorator patterns are recognized when the app or router is constructed in the same lexical scope.

## Evidence and metrics

| Data | Interpretation |
| --- | --- |
| Containment | Indexed source hierarchy. |
| Imports | Syntactic import evidence. A conditional or function-local import can appear even when runtime conditions bypass it. |
| Calls and inheritance | Inferred source relationships. Runtime dispatch, monkey-patching, and type flow can change the actual target. |
| Endpoint bindings | Inferred from supported decorators. Router prefixes and dynamically registered routes may be absent. |
| Import cycles | Strongly connected groups in the resolved file import graph. |
| Change impact | Incoming graph reachability within the selected depth. It identifies potential dependents. |
| Complexity | A per-function branch estimate. The score starts at one and increases for supported decisions. |
| Coupling | Distinct indexed relationships attached to a symbol. |

The Dependencies and Call paths views show navigable paths. Unresolved references stay visible in the inspector. The optional Ollama investigation makes up to four model requests and dispatches up to nine allowlisted tool calls. Cloud and local model workflows link answers to evidence from the active index. A source link identifies where to verify the answer.

## Index boundaries

- The service binds to loopback. The workspace keeps the bundled sample and two recent user indexes in memory.
- Imports accept public GitHub URLs, owner/repo shorthand or absolute local folder paths. Local directory links, junctions, common dependency folders, large files, binary files, and likely secret-bearing files are skipped.
- Default budgets include 1,500 files, 350 KB per file, 15 MB of indexed source, 24 MB per compressed GitHub snapshot, and 64 MB after decompression. The index reports when coverage is limited.
- The graph displays up to 380 nodes. Projects with over 180 indexed nodes open in the files-only view. Search still covers the full index. Selecting a symbol in search brings it into the graph.

## Map views

![Waypoint files and their symbols in the dark graph view](assets/bubble-map.jpg)

The code map opens on **Graph**. The [layout](../frontend/src/bubbles.ts) uses D3 forces to position file groups, with each file’s Python symbols arranged around it. Larger bubbles indicate more connections within a node type. Gray links connect groups. Hover a bubble to highlight its direct neighbors, or select it to open the inspector. Drag a file to reposition its group, drag the background to pan and scroll to zoom. Select the zoom percentage to fit the graph or the frame icon to restore the original positions.

Select **Trace** and choose two bubbles to see the shortest connection in the current graph. The highlighted path follows visible links in either direction, including file and folder membership. Select a name along the path to inspect it. Choose a different destination to compare paths, or press Esc to finish. Use **Call paths** for inferred Python call directions.

With the graph focused, use the arrow keys to move between bubbles and Enter to select one. The map keeps its zoom level when the inspector opens or closes.

Select **Advanced** to isolate one or two steps from a selected node. These steps follow visible links in both directions, including containment. Use **Direction arrows** to see the original direction. **Files and folders only** combines cross-file links between the same endpoints. You can also show external packages, filter types, hide dependency links, adjust spacing and bubble size, or change colors and labels.

Press `/` to search. The expand icon hides the main navigation for a focused view. Press Esc to restore it. Use the **Graph** dropdown to change views.

| Direction | Primary interaction |
| --- | --- |
| Graph | Explore connected bubbles, then select a node to inspect its links and source. |
| Tree | Browse folders, files and symbols one level at a time. |
| Orbit | Rotate a map of up to 150 files. |
| Dependencies | Walk outgoing relationships or find potential dependents of the selected node. |
| Call paths | Follow statically inferred calls from a selected function or endpoint. |
| Complexity | Rank indexed Python functions by branch estimate or relationship count. |

## Further phases

Possible extensions include persistent incremental indexes, more language adapters, and evaluation against benchmark repositories. The automated suite uses a simulated Ollama endpoint for tool dispatch and citation validation.

## Run locally

Requires Python 3.11 or newer and Node.js 22.12 or newer.

```powershell
# Run from the Repovision project folder.
.\start.ps1
```

Open [the local workspace](http://127.0.0.1:8765/). Paste a public GitHub URL, open a local folder, or choose **Try demo**. GitHub imports accept an optional branch, tag, or commit.

Run `.\start.ps1 -Setup` to refresh dependencies and rebuild after source changes. The launcher serves the API and built frontend from one loopback address.

## Explore

Choose **System**, **Light** or **Dark** from the header. The preference is saved in this browser when local storage is available. System tracks the operating system. Orbit respects reduced motion and includes pause and reset controls.

- **Overview** extracts the project description and documented setup commands. For GitHub imports, **Raw README** opens the source at the indexed commit when available.
- **Interview prep** provides practice questions with source-backed talking points. **Copy practice notes** includes the source paths and line numbers.
- In the **Code map**, use the [view menu](#map-views) to switch between **Graph**, **Tree**, **Orbit**, **Dependencies**, **Call paths** and **Complexity**. In Orbit, drag or use the arrow keys to rotate, then select a file to inspect its source.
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
npm.cmd run build
npx.cmd playwright install chromium --only-shell
npm.cmd test
Pop-Location
```

## Screens from Waypoint

[![The line reader showing a call and its related definition](assets/line-reader.jpg)](assets/line-reader.jpg)

[![Call paths from the Waypoint route planner](assets/call-paths.jpg)](assets/call-paths.jpg)
