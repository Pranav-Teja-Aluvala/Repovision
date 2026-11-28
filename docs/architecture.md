# Architecture and scope

## Data flow

```mermaid
flowchart LR
  A[Local folder or public GitHub ref] --> B[Bounded source snapshot]
  B --> C[Python AST inventory]
  C --> D[NetworkX evidence graph]
  D --> E[FastAPI query endpoints]
  E --> F[React and D3 workspace]
  D --> G[Bounded evidence selection]
  G --> H[Hugging Face models, Gemini, OpenAI, or ChatGPT prompt]
  D --> I[Read-only LangGraph tools]
  I --> J[Local Ollama]
```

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
- Imports accept public GitHub HTTPS repositories or absolute local folder paths. Local directory links, junctions, common dependency folders, large files, binary files, and likely secret-bearing files are skipped.
- Default budgets include 1,500 files, 350 KB per file, 15 MB of indexed source, 24 MB per compressed GitHub snapshot, and 64 MB after decompression. The index reports when coverage is limited.
- The Full graph caps its initial rendering at 380 nodes for large indexes. The available index stays searchable in the Explorer.

## Map views

| Direction | Primary interaction |
| --- | --- |
| Structure | Browse folders and files in the tree, or switch to the full D3 force graph. |
| Dependencies | Walk outgoing relationships or find potential dependents of the selected node. |
| Call paths | Follow statically inferred calls from a selected function or endpoint. |
| Complexity | Rank indexed Python functions by branch estimate or relationship count. |

## Further phases

Possible extensions include Git architecture comparisons, persistent incremental indexes, more language adapters, and evaluation against benchmark repositories. The automated suite uses a simulated Ollama endpoint for tool dispatch and citation validation.
