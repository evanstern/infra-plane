# Research: Cited Q&A over knowledge sources

**Feature**: [spec.md](spec.md) | **Date**: 2026-12-09

Each entry gives a decision, the reason, and the alternatives rejected. Facts about external
systems were checked on 2026-12-09 against the live system or the package registry.

## R1 — LLM provider adapter: plain `fetch`, no vendor SDK

- **Decision:** a new package `llm-openai` speaks `POST {base}/chat/completions` with
  `stream: true`, using Node's `fetch` and a small server-sent-events parser. It reads
  `choices[0].delta.content` from each `data:` line and stops at `data: [DONE]`.
- **Why:**
  - The Chat Completions wire format is small and stable, and every gateway serves it (ADR-0006).
  - The adapter needs two calls only: a streamed answer and a short non-streamed judge call.
  - A vendor SDK pulls in retries, telemetry hooks and types for features this slice must not use
    (FR-006).
- **Rejected:** the `openai` npm package (large, and it invites vendor-specific options);
  LangChain-style frameworks (they own the prompt and citation model, which ADR-0010 keeps
  in the app).
- **Capabilities:** the adapter declares `{ streaming: true }` and nothing else. The core reads
  capabilities but requires none (ADR-0006).
- **Errors:** connect failure, a non-2xx status or a stream that stops without `[DONE]` raises
  `PortError(Unreachable)` or `PortError(Invalid)`. The core turns either into the
  "model unavailable" reply (spec edge case).

## R2 — Akashic adapter: MCP client over Streamable HTTP

- **Decision:** a new package `source-akashic` uses `@modelcontextprotocol/client` 2.5.0 (the
  client half of the SDK line the server already uses, `@modelcontextprotocol/server` 2.5.0)
  with the Streamable HTTP transport and a static bearer token from configuration.
- **Facts checked against a live Akashic, 2026-12-09:**
  - `search_knowledge(query, top_k, source)` returns `matches[]`, each with `id`, `title`,
    `snippet`, `score`, `kind`, `category` and `updated_at`. `source: "all"` searches curated
    notes and indexed repository content together.
  - `get_knowledge(id)` returns the full `body`, `updated_at`, `scope` (for example
    `repo:<name>`) and `ref`. Indexed repository entries also carry `attributes.file`,
    `attributes.line`, `attributes.end_line` and `attributes.last_commit_sha`.
  - `list_repos()` returns each repository's URL, branch and `last_parsed_rev`.
- **Mapping to the context-source port (ADR-0007):**
  - `search` → `search_knowledge` with `source: "all"`. Rank is the position in `matches`, not
    `score`, because fusion uses ranks only (FR-017).
  - `fetch` → `get_knowledge`. The reference at version is:
    - for an indexed repository entry: `repo:<name>`, `file`, lines and `last_commit_sha`. The
      link to the original is the repository URL from `list_repos` plus file and commit, when
      the URL is a web URL; otherwise no link.
    - for a curated entry: the entry id at `updated_at`. No link outside Akashic.
  - `currentVersion(ref)` → `get_knowledge` again, returning `last_commit_sha` or `updated_at`.
    A missing entry returns `null` with reason "gone".
- **Known limit:** staleness is measured against Akashic's index, not the repository's live
  head. A file changed upstream and not yet re-indexed is not shown stale. ADR-0007's example
  ("indexed commit against the repository HEAD") would need a version-control adapter. That is
  out of scope here; the hover text says "as indexed".
- **Rejected:** `build_context`. It returns a token-budgeted blend with its own ranking, which
  would hide individual items from fusion and citation.

## R3 — Live-state source over the hypervisor port

- **Decision:** a new package `source-hypervisor` implements the context-source port on top of
  `HypervisorPort` from slice 1. It imports `@infra-plane/core` only.
- **Search:** it reads `listNodes()` and `listVms()` and matches query words against node names,
  VM names, VM ids and status words. Each matching VM or node is one hit. No match returns no
  hits, quickly.
- **Fetch:** it renders one VM (or node) as a short fact sheet: name, node, status, lock, CPU,
  memory, disk, uptime. The version is the `observedAt` time, and the reference is
  `live:vm/<node>/<vmid>` or `live:node/<id>`. The link is the VM's page in this UI.
- **Current version:** always the time of a fresh read. A cited live chunk is therefore always
  "as of <time>", never stale in the document sense. The hover shows the read time.
- **Live state wins (FR-013):** the system prompt states that chunks labelled `live` describe
  the running system, and that when they disagree with a document the model must say so and
  follow live state. Fact sheets are labelled `live` in the prompt.

## R4 — Routing

- **Decision:** with two configured sources, the router queries every source on every turn.
  Each source carries optional routing hints in configuration, reserved for later slices.
- **Why:** FR-014 allows querying every source when routing cannot choose. The live source
  returns no hits in milliseconds when no name matches, so querying it costs almost nothing.
  A model-based router would add a model call to the critical path for no gain at two sources.
- **Revisit when:** a third source is added, or a source's search costs more than its deadline
  budget allows.

## R5 — Fusion, fetch and chunking

- **Decision:**
  - Reciprocal Rank Fusion with k = 60 over each source's ranked hits.
  - Fetch the top 8 fused hits, in parallel, each under the source's deadline.
  - Split fetched content into chunks of about 1,200 characters with 200 characters of overlap,
    on paragraph or line boundaries where possible. Keep at most 3 chunks per item and 16 per
    turn, choosing the chunks that contain the most query words.
- **Why:** k = 60 is the value from the original RRF paper and the common default. The budgets
  keep a turn's prompt well under 16k tokens, which every current gateway model accepts.
- **Rejected:** score normalisation across sources (ADR-0007 forbids comparing scores).

## R6 — Streaming with checks before display

- **Decision:** the server buffers the model's stream into sentences. A sentence is released to
  the client only after its markers pass level 1 and its quotes pass level 2.
  - A sentence ends at `.`, `?` or `!` followed by whitespace, at a blank line, or at a list
    item end.
  - Markers match `\[S(\d+)\]` exactly. Any other bracket form is plain text (spec edge case).
  - Level 1: each handle must be in the turn's supplied set. A failing marker is removed and the
    sentence is flagged uncited if no valid marker remains.
  - Level 2: text inside double quotes, 12 characters or longer, must occur in a cited chunk
    after whitespace and quote normalisation. A failing quote marks that citation unsupported.
  - A sentence with no valid marker is flagged uncited, except the abstention line.
- **Why:** FR-022 requires both checks before display. Checking per sentence keeps the stream
  visibly live while never showing an unchecked citation.
- **Abstention:** the system prompt tells the model to reply with the single line
  `NO_SUPPORTED_ANSWER` when no chunk supports an answer. The server replaces it with the
  abstention text (FR-026). It also abstains when every citation in the finished answer failed
  level 1 or 2.

## R7 — Level 3 judge

- **Decision:** after the answer completes, one judge call per citation runs through the same
  provider port, using the judge model from configuration. The prompt gives the claim sentence
  and the chunk text and asks for one word, `SUPPORTED` or `UNSUPPORTED`. Any other reply counts
  as not verified.
- Concurrency is 4 calls per answer. A judge deadline of 45 seconds per answer meets SC-003's
  60 seconds. Citations still open at the deadline become "not verified".
- **Rejected:** an NLI model. It needs a second runtime; the spec's assumptions defer it.

## R8 — Conversations

- **Decision:** a conversation is the set of answer records with one `conversationId`. There is
  no conversation record type (spec Key Entities).
  - Handles are numbered from the highest handle used so far in the conversation.
  - Each turn re-supplies every chunk cited in earlier turns, under its original handle, then
    adds the new chunks (FR-021). Earlier answers are given to the model as prior messages with
    their markers kept, but they are never sources.
  - Only the conversation's first actor may continue it. The turn limit defaults to 10 and is set
    by `IP_QA_MAX_TURNS`.
- **Ordering:** a turn is written with compare-and-set on the previous turn's record, so two
  follow-ups sent at once cannot both become turn N.

## R9 — Transport to the UI

- **Decision:** `POST /api/qa/turns` starts a turn and answers with a server-sent-events stream
  (Hono's `streamSSE`, as slice 1's task log does). The stream stays open until level 3 ends or
  its deadline passes, then closes. A page loaded later reads the stored answer record.
- **Events:** `turn` (ids), `sources` (searched, timed out, failed), `sentence` (text, citations
  with level 1–2 results, uncited flag), `abstain`, `verdict` (level-3 result per citation),
  `error`, `done`. Contract: [contracts/qa-surfaces.md](contracts/qa-surfaces.md).

## R10 — Records and storage

- **Decision:** add the record type `answer` to the record-store port and to the server's routing
  table. The built-in store keeps every type in one generic table, so no migration is needed.
- The answer record is written once when the turn finishes streaming, then updated by
  compare-and-set when level 3 finishes (FR-028). It stores cited chunk text and references, never
  uncited fetched content (FR-010).
- Audit: one entry per question, from either actor, written through slice 1's audited paths
  (`audited.ts` for the API, `registerAuditedTool` for MCP).
- Cache: fetched items are cached in process memory for 10 minutes, keyed by source and item id.
  Nothing fetched is written to the store except cited chunks (FR-010).

## R11 — Design system

- **Fact:** spec 002 already ships a `Citation` state family with four states: supported,
  unsupported, checking, stale. Its FR-017 chip and hover card exist with no consumer until
  this slice.
- **Gap:** FR-024 needs a fifth state, "not verified", and FR-025 / US3 need "version unknown".
  The uncited-sentence flag also needs a marker.
- **Decision for the plan:** propose `Citation: not-verified` (`CircleHelp`, `unknown`, `pale`),
  a "version unknown" label on the hover card rather than a new state, and `Marker: uncited`
  (`CircleAlert`, `warn`, `mid`). **Colour vocabulary is the operator's decision** (TASK-10's
  OC-2 set this precedent), so the proposal is an operator checkpoint before the UI tasks run.

## R12 — Configuration

New variables, following slice 1's rules (`X_FILE` allowed for secrets; errors name the variable,
never the value):

| Variable                | Meaning                                         | Default         |
| ----------------------- | ----------------------------------------------- | --------------- |
| `IP_LLM_KIND`           | `openai` or `fake`                              | —               |
| `IP_LLM_URL`            | Gateway base URL                                | —               |
| `IP_LLM_API_KEY`        | Gateway credential (secret)                     | —               |
| `IP_LLM_MODEL`          | Answering model                                 | —               |
| `IP_LLM_JUDGE_MODEL`    | Level-3 judge model                             | answering model |
| `IP_AKASHIC_URL`        | Akashic MCP endpoint; unset disables the source | unset           |
| `IP_AKASHIC_TOKEN`      | Akashic bearer token (secret)                   | —               |
| `IP_SOURCE_DEADLINE_MS` | Per-source deadline for search and fetch        | 4000            |
| `IP_QA_MAX_TURNS`       | Turn limit per conversation                     | 10              |

The live-state source is always on, because the hypervisor connection is always configured.

## R13 — Testing

- Contract suites in `packages/core/test/contract/` for both new ports, run by every adapter.
- `llm-fake`: scripted streams per prompt match, scripted judge verdicts, injectable delay and
  failure.
- `source-fake`: scripted hits, versions, delays and failures; two instances exercise fan-out,
  timeouts and fusion (FR-012 decision).
- `source-akashic`: recorded MCP responses replayed through an in-process MCP server built with
  `@modelcontextprotocol/server`; an opt-in run against a real endpoint reads
  `IP_TEST_AKASHIC_*` from the environment only.
- `llm-openai`: recorded SSE fixtures served by a local HTTP stub; an opt-in run reads
  `IP_TEST_LLM_*`.
- Playwright: the quickstart walk in both themes, against the fake LLM and fake sources.
