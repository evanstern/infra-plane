# Feature Specification: Try a search — one query against one engine

**Feature Branch**: `claude/project-thread-h5h0rm` (task TASK-137, card CE-2)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-137. Design: `docs/decisions/task-135-context-engines.md` (Try a search taken
from option B), `docs/design/product/SPEC.md` §7.4 (Overview, item 2), card CE-2 in
`docs/design/context-engines/CARDS.md`. Builds on spec 082 (TASK-136): the
`ContextEngineService` (`packages/core/src/app/engines/`), its observing decorator and
`engine-call` records, `/api/engines/:engine`, and the engine page's Overview.

## Operator answers

- **SPEC §17 Q16 — how Try a search is recorded** (decision card, 2026-12-12 11:00Z): **audited
  like other reads.** Each query goes in the audit log as a read (engine, query, hit count,
  time). It is never stored as an answer, conversation or citation. Any signed-in operator may
  run it, on any engine, personal or not.

## Decisions this spec makes

- **D1. One engine, no fan-out.** `ContextEngineService.trySearch(engine, query)` calls that
  engine's (observed) `search` once, under the engine's own deadline (the per-entry `timeoutMs`
  for a `source-mcp` engine, else the Q&A source deadline). No routing, no fusion, no LLM, no
  other engine. Its outcome is an ordinary engine call (spec 082 D2), so it counts toward the
  engine's state like any other search. `tryFetch(engine, id)` calls the engine's `fetch` once
  under the same deadline.
- **D2. Hits as the engine gave them.** Each hit shows rank (the engine's own 1-based order),
  title, id and snippet. The port has no score and gives a version only on fetch (ADR-0015);
  this card does not change the port, so the list shows the engine's rank in place of a score,
  and the version column reads "on fetch" until the hit is fetched, then the fetched
  `ref.version`. A status line gives the count, the time taken, and says "In an answer these
  hits are fused with the other engines' results."
- **D3. Fetch.** Fetch on a hit shows the fetched title, version, `updatedAt`, a link to the
  original when `ref.url` is set, and the content cut to the same length an answer's chunk is
  cut to (reuse the Q&A constant; do not add a second one), rendered as quoted source text
  (plain text in a quote block, never as markdown or HTML, as answers treat source text). A
  `null` fetch reads "Gone: the engine no longer has this item."
- **D4. Failure.** A timeout reads "Did not answer in time (N ms)". A failure reads "Failed
  after N ms: <short code>" (the decorator's code, never the error's message). When the engine
  is `unreachable` (spec 082 D3) the field and button are disabled and the card says "This
  engine is unreachable. It last answered <time, ago>" or "It has not answered since infra-plane
  started recording" when no ok search is recorded.
- **D5. API.** `POST /api/engines/:engine/search` `{ query }` → `{ hits, ms, outcome }` and
  `POST /api/engines/:engine/fetch` `{ id }` → `{ item | null, ms, outcome }`. POST because the
  query is operator text, not a cacheable read; both are session-only and CSRF-checked like the
  other POST routes, zod-validated (query 1-500 chars, trimmed, non-empty; id 1-1000 chars).
  Unknown engine → 404 with the shared error code the engine GET uses. Audited through
  `audited` as reads `engines.search` (args: engine, query; result: hit count, outcome, ms) and
  `engines.fetch` (engine, id, outcome, ms). No conversation, answer, handle or citation record
  is written (a test asserts the answer and conversation stores are untouched).
- **D6. The assistant's tool.** A read Operation `search_engine` `{ engine, query }` in
  `packages/core/src/app/operations/` (effect class: read) running `trySearch`, returning the
  hits as a tool result; and `fetch_engine_item` `{ engine, id }` running `tryFetch`. Both are
  offered on the `estate.engine` profile (added to its `tools`), and the profile's suggestions
  gain "Search only this engine for …". The result is cited like any tool result (spec 039 /
  ADR-0050). Source content in the tool result is marked untrusted the way other source text
  is (`operations/untrusted.ts`). The MCP endpoint exposes them under the same tool-set rules as
  other read operations.
- **D7. Placement.** The card is the first section of the engine Overview, above Engine facts
  (SPEC §7.4 Overview order; the unreachable banner, TASK-139, will go above it). One field, one
  Search button, Enter submits. Results replace on each search; no history is kept. At 390 px
  the hits table stacks with column labels.

## Acceptance criteria (mirror TASK-137's AC 1-5)

1. A query on an engine's Overview calls only that engine's `search` under its own deadline and
   lists hits with rank, title, id, version (on fetch) and the engine's rank (a unit test
   proves no other engine's `search` is called).
2. Fetch on a hit shows the fetched text cut to the answer chunk length as quoted source text;
   a not-found reads as gone.
3. A timeout or a refused connection shows as such, with the time taken; for an unreachable
   engine the field is disabled and the card says when it last answered.
4. No conversation, answer or citation record is written; each search and fetch is one audit
   entry (Q16).
5. The assistant on an engine page can run `search_engine`, and its result is cited like any
   tool result.

## Out of scope

Comparing against the fused ranking; saving queries; a search over all engines (that is an
ordinary question); engine-side scores (would be a port change, TASK-140).
