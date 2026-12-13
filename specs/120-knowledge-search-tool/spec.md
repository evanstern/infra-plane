# Feature spec: The assistant searches the knowledge sources with its own query

**Task:** TASK-149 · **Spec:** 120 · **Wave:** 5, lane A · **Created:** 2026-12-13

## Why

TASK-114 (spec 091) found that when the first retrieval misses, the assistant cannot search the
notes again with a query of its own. Tool results cite as live state today (ADR-0050). Notes found
by a tool must keep provenance `documented`. TASK-123 (spec 096) added `OperationEvidence.document`,
which turns one operation result into one `document` chunk; this spec reuses it.

## What changes

### D1. Two read operations, in the assist base set and the default agent set

- `knowledge_search` (`query` string 1..500, `sources?` string[] of configured source names,
  `limit?` 1..10, default 5). It runs the same retrieval the answer path runs (`runQuery` in
  `qa-query.ts`, or the shared function under it: same sources, deadlines, ranking and fusion, and
  the same per-source failure handling), over the knowledge sources the turn may read. It returns hits
  `{ source, itemId, title, snippet, updatedAt }` and a list of sources that failed or timed out.
  Navigation only: `evidence.document: () => null`, so a search makes no citable chunk.
- `knowledge_fetch` (`source`, `itemId`). It fetches one item through that source's port (the same
  fetch the answer path uses, with its cache) and returns its text. Its result cites as a
  **document**: `evidence.document` returns source, item id, title, version (the item's ref version,
  or the source's current version as the answer path records it) and updatedAt, with the item text
  as the chunk text. The citation chip and hover look the same as a note cited by the first retrieval.
- Only knowledge sources are searched: those the answer path searches (Akashic notes, MCP sources,
  history, engines in retrieval if they are in that set). Live-state sources (hypervisor, health,
  backups, logs, storage, alerts, runtime) are left out. They already have their own tools. The
  operation's description names the configured sources.
- Source text in results (titles, snippets, content) goes inside the untrusted envelope (spec 053
  D6), as the engine tools do. The document chunk text is the unwrapped content, as the answer path
  gives it to the model today.
- `requires`: offered only when at least one knowledge source is configured.
- Audit: kind `read`, target the query or `source:itemId`. A repeated read is written once per
  window (ADR-0085).

### D2. Prompt

- Answer-prompt rule 13, used when `knowledge_search` is offered: when the supplied notes do not
  answer the question, search the knowledge sources with a better query (names, synonyms, the
  entity's id), fetch the best hits, and cite them. Never say there are no notes on a subject
  before searching (this extends rule 9 from spec 091).

### D3. Tests and eval

- Core: a first retrieval that misses and a `knowledge_search` + `knowledge_fetch` that finds the
  note. The fetched note is cited with provenance `documented`, not `live`, and judged like any
  document citation. Search makes no chunk. Unknown source or item is refused as `not-found`. Live
  sources are not searched.
- The demo LLM's tool step: a question whose first retrieval has no supplied chunks, and that names
  a demo note topic, calls `knowledge_search` and then `knowledge_fetch` on the top hit. A demo eval
  case covers it (`mustCite` that note). `pnpm eval:demo` stays within its thresholds, and
  `no-source-trivia` still abstains.
- Tool-set counts and MCP goldens are updated. If the server test harness pins goldens, follow the
  pattern TASK-123 used.

## Acceptance (from the card)

1. The assistant can search the knowledge sources with a query it writes, inside the tool loop.
2. Notes found this way are cited with documented provenance, not live.
3. A test covers a first retrieval that misses and a tool search that finds the note.
