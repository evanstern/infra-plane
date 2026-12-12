# Feature Specification: A second context engine

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-49 · **Spec:** 071
**Status:** Final. Operator answers, 2026-12-12 (decision cards, W3-OC-1, W3-OC-2): the
second engine is the operator's personal memory server through a generic MCP search/fetch
adapter; personal sources are opted in per deployment (configured means searched, for people and
agents alike). The per-question toggle first built was removed after the answer.

## Context

The context-source port (ADR-0015) and rank fusion in cited Q&A were built for many engines,
but only Akashic is real (plus live sources and, from spec 070, the forge history). The
assistant design proposes consuming MCP at three levels; level 1 is "an MCP server as a
context source" through the `search`/`fetch` tool convention
(docs/design/assistant/capabilities.md). ADR-0007/0015 forbid a local copy of content; only a
per-adapter pointer index is allowed when an engine's own search is weak.

## Outcome

Answers can draw on a second engine, configured per deployment, proving the
port with more than one real engine.

## Design decisions for this spec

- **D1. Generic MCP source adapter (operator's pick, recommended).** `packages/source-mcp`
  implements `ContextSourcePort` over any MCP server that serves `search(query)` returning
  `{results: [{id, title, url}]}` and `fetch(id)` returning `{id, title, text, url,
  metadata}` (the common search/fetch convention). It is configured as data, one entry per
  server; no per-engine code. Streamable HTTP transport with a bearer token; the existing
  `@modelcontextprotocol/client` 2.5.0 dependency.
- **D2. Versions.** A fetched item's version is `metadata.updated_at` when present, else a
  hash of its text (version basis `as-indexed`). `currentVersion` re-fetches and compares; a
  `fetch` miss is `gone`.
- **D3. Configuration as data.** `IP_MCP_SOURCES_FILE` points at a JSON or YAML file listing
  sources: `name`, `url`, `tokenEnv` (the name of an env var holding the token, never the
  token), `kind` (`document`), `personal` (boolean), optional `maxResults` and `timeoutMs`.
  Validated by zod at startup; a missing token variable fails startup with a clear message.
  `IP_FAKE_SOURCE=true` adds an in-process fake MCP server source for the demo and tests.
- **D4. Personal sources (operator's pick: per deployment).** Configuring a source opts it in:
  it is searched for every question, by people and agents alike. `personal: true` is a label
  only (shown in Settings > Sources and on the Sources line as "(personal)"); it changes no
  search behaviour. A deployment that does not want personal notes in answers leaves the source
  out of the file.
- **D5. Fusion.** Hits join the existing rank fusion like any source; no weighting change.
- **D6. Pointer-index fallback: not built.** The first configured engine does its own
  semantic search (vector store behind its `search`), so the fallback is unneeded now. The
  adapter keeps a seam (`searchStrategy: "engine"`) so a pointer index can be added per source
  later without a port change.
- **D7. Untrusted text.** Fetched text enters only as source chunk text, capped in length, as
  for every other document source.
- **D8. Settings > Sources.** A read-only list of configured sources: name, kind, personal,
  reachable (last search outcome) and version basis. No editing in the UI (config is data).

## User stories

1. As the operator, I configure an MCP search/fetch server as a source by adding an entry to a
   file, without code.
2. As the operator, once I configure my personal notes as a source, answers cite them.
3. As the operator, I see which sources are personal, in Settings and on the Sources line.
4. As the operator, I see in Settings which sources exist and whether they answer.

## Functional requirements

- FR-001 `source-mcp` adapter per D1-D2 with tests against an in-process MCP server.
- FR-002 Config file per D3, zod-validated, tokens only by env-var name.
- FR-003 Personal sources per D4: a label only; no request field, toggle or opt-in record.
- FR-004 Fusion per D5; the demo shows a fused answer from two document engines.
- FR-005 Settings > Sources per D8.
- FR-006 Demo golden case (spec 068) citing the personal demo source; `pnpm eval:demo` passes.
- FR-007 Docs: `docs/mcp-sources.md` for setup, written for AI-guided configuration; deploy
  variables in `docs/deploy.md`.
- FR-008 e2e: ask, see a citation from the personal source labelled personal on the Sources line.

## Acceptance criteria

1. An MCP search/fetch server configured only by a file entry answers questions with cited,
   validated chunks.
2. A configured personal source is searched like any other and is labelled personal.
3. Settings > Sources lists the configured sources and their state.
4. The demo set cites the personal source and passes.

## Out of scope

- The pointer-index fallback (seam only, D6).
- MCP levels 2 and 3 (port adapters, pass-through tools; TASK-73).
- Live runs against the operator's real server: build uses fakes (W3-OC-3).
