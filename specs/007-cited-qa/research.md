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
  LangChain-style frameworks (they own the prompt and the citation model, which ADR-0010 keeps
  in the app).
- **Capabilities:** the adapter declares `{ streaming: true, nativeCitations: false }`. The core
  reads capabilities but requires none (ADR-0006).
- **Errors:** connect failure, a non-2xx status or a stream that stops without `[DONE]` raises
  `PortError(Unreachable)` or `PortError(Invalid)`. The core turns either into the
  "model unavailable" reply (spec edge case).

> **Amended 2026-12-10 by spec 015 (TASK-21):** the end-of-stream rule is: a stream ends normally at `data: [DONE]` or after a chunk that carries a
> `finish_reason`; it is `Invalid` only when it ends with neither. A real gateway may close after the
> finish reason without sending `[DONE]`. `stream` returns an `LlmStreamEnd` whose `stopReason` is
> `"stop"` (finish reason `stop`, or none before `[DONE]`), `"length"` (`length` or `max_tokens`) or
> `"other"` (any other finish reason).

## R2 — Akashic adapter: MCP client over Streamable HTTP

- **Decision:** a new package `source-akashic` uses `@modelcontextprotocol/client` 2.5.0 (the
  client half of the SDK line the server already uses, `@modelcontextprotocol/server` 2.5.0)
  with the Streamable HTTP transport and a static bearer token from configuration.
- **Facts checked against a live Akashic, 2026-12-09:**
  - `search_knowledge(query, top_k, source)` returns `matches[]`, each with `id`, `title`,
    `snippet`, `score`, `category`, `updated_at`, and `kind` for indexed entries.
    `source: "all"` searches curated notes and indexed repository content together.
  - `get_knowledge(id)` returns `body`, `updated_at`, `scope` and `document_time`. Three shapes
    were observed:
    - **Indexed code entry:** `scope: repo:<name>`, `ref: <path>#<symbol>`, and `attributes`
      with `file`, `line`, `end_line` and `last_commit_sha`.
    - **Indexed document entry:** `scope: repo:<name>`, `ref: <path>`, and `attributes` with
      `last_commit_sha` only (no lines). Bodies can be long: one observed body was 25,000
      characters.
    - **Curated entry:** `scope: global` or a project scope, no `ref`, no `attributes`. Its
      only version is `updated_at`.
  - `list_repos()` returns each repository's name, URL, branch and `last_parsed_rev`.
- **Mapping to the context-source port (ADR-0015):**
  - `search` → `search_knowledge` with `source: "all"`. Rank is the position in `matches`, not
    `score`, because fusion uses ranks only (FR-017).
  - `fetch` → `get_knowledge`. The reference at version is:
    - **indexed entry:** locator `repo:<name>/<ref>`, version `last_commit_sha`. The link is the
      repository URL from `list_repos` plus path and commit, when that URL is a web URL;
      otherwise no link.
    - **curated entry:** locator `akashic:<id>`, version `updated_at`. No link.
  - `currentVersion(ref)` → `get_knowledge` again, returning the same field. A missing entry
    returns `known: false, reason: "gone"`.
  - `capabilities()`: `{ currentVersion: true, versionBasis: "as-indexed", kind: "document" }`.
- **Known limit:** staleness is measured against Akashic's index, not the repository's live
  head. A file changed upstream and not yet re-indexed is not shown stale. ADR-0015 records this
  and the hover text says "as indexed".
- **Rejected:** `build_context`. It returns a token-budgeted blend with its own ranking, which
  would hide individual items from fusion and citation.

## R3 — Live-state source over the hypervisor port

- **Decision:** a new package `source-hypervisor` implements the context-source port on top of
  `HypervisorPort` from slice 1. It imports `@infra-plane/core` only.
- **Items:** three kinds of item, so both list questions and single-VM questions work:
  - **Inventory:** one item for the whole inventory, a table with one row per VM (name, node,
    status, lock, CPU, memory, uptime). It is always the first hit when the question mentions
    VMs, nodes or a status word ("running", "stopped", "locked"…).
  - **Node:** one item per node, with its status and the table of its VMs.
  - **VM:** one item per VM, with its full fact sheet.
- **Search:** it reads `listNodes()` and `listVms()` once per turn and matches query words
  against names, VM ids and status words. Inventory first, then matching nodes, then matching
  VMs. No match returns no hits, quickly.
- **Chunking:** live items are exempt from the 3-chunks-per-item cap. Each table row is a whole
  line and never split. One inventory row is about 80 characters, so 100 VMs fit in about seven
  chunks.
- **Version:** the read time. The reference is `live:inventory`, `live:node/<id>` or
  `live:vm/<node>/<vmid>`; the link is the matching page in this UI.
- **Capabilities:** `{ currentVersion: true, versionBasis: "live", kind: "live" }`. Its current
  version is always "now", so a live citation shows "as of <time>", never stale.
- **Live state wins (FR-013):** the system prompt states that chunks labelled `live` describe
  the running system, and that when they disagree with a document the answer must say so and
  follow live state.
  - **Tested mechanically:** live chunks are labelled in the prompt; the rule is present in the
    system prompt; a fake-model scenario that answers from live state passes all checks.
  - **Not testable with fakes:** whether a real model obeys the rule. Plan checkpoint OC-2
    covers that on a real run.

## R4 — Routing

- **Decision:** with two configured sources, the router queries every source on every turn.
  Each source carries optional routing hints in configuration, reserved for later slices.
- **Why:** FR-014 allows querying every source when routing cannot choose. The live source
  returns no hits in milliseconds when nothing matches, so querying it costs almost nothing. A
  model-based router would add a model call to the critical path for no gain at two sources.
- **Revisit when:** a third source is added, or a source's search costs more than its deadline
  budget allows.

## R5 — Fusion, fetch and chunking

- **Decision:**
  - Reciprocal Rank Fusion with k = 60 over each source's ranked hits.
  - Fetch the top 8 fused hits, in parallel, each under the source's deadline.
  - Split document content into chunks of about 1,200 characters with 200 characters of overlap,
    on paragraph or line boundaries where possible. Keep at most 3 chunks per document item,
    choosing those with the most query words. Live items follow R3.
  - At most 16 chunks per turn, carried chunks included (data model, next-turn rules).
- **Why:** k = 60 is the value from the original RRF paper and the common default. The budget
  keeps a turn's prompt under about 16k tokens, which every current gateway model accepts.
- **Rejected:** score normalisation across sources (ADR-0007 forbids comparing scores).

## R6 — Streaming with checks before display

- **Decision:** the server buffers the model's stream into sentences. A sentence is released to
  the client only after its markers pass level 1 and its quotes pass level 2.
  - A sentence ends at `.`, `?` or `!` followed by whitespace, at a blank line, or at a list
    item end.
  - Markers match `\[S(\d+)\]` exactly. Any other bracket form is plain text (spec edge case).
  - Level 1: each handle must be in the turn's supplied set. A failing marker is removed. The
    sentence is flagged uncited if no valid marker remains.
  - Level 2: text inside double quotes, 12 characters or longer, must occur in a cited chunk
    after whitespace and quote normalisation. A failing quote marks that citation unsupported.
  - A sentence with no valid marker is flagged uncited.
- **Why:** FR-022 requires both checks before display. Checking per sentence keeps the stream
  visibly live while never showing an unchecked citation.
- **Abstention, early:** the system prompt tells the model to reply with the single line
  `NO_SUPPORTED_ANSWER` when no chunk supports an answer. The server recognises it before any
  sentence is released and sends `abstain` (FR-026). No model call is made when no source
  returned a hit.
- **Abstention, late:** when the answer ends and every citation in it failed level 1 or level 2,
  the server sends `abstain` with `retract: true`. Clients remove every sentence of that turn and
  show the abstention. The answer record keeps the sentences with `retracted: true`.
- **Uncited answers:** when the answer ends with released sentences but no valid citation at
  all, it is also retracted (Constitution IV: never present an uncited answer as fact).

## R7 — Level 3 judge

- **Decision:** after the answer completes, one judge call per citation runs through the same
  provider port, using the judge model from configuration. The prompt gives the claim sentence
  and the chunk text and asks for one word, `SUPPORTED` or `UNSUPPORTED`. Any other reply counts
  as not verified.
- Concurrency is 4 calls per answer. A judge deadline of 45 seconds per answer meets SC-003's
  60 seconds. Citations still open at the deadline become "not verified".
- **Rejected:** an NLI model. It needs a second runtime; the spec's assumptions defer it.

> **Amended 2026-12-10 by spec 011 (TASK-16):** the judge's token budget is 256 by default and set by `IP_QA_JUDGE_MAX_TOKENS` (16 to 4096).
> The verdict is read from the leading word of the reply, so a reply that adds text after
> `SUPPORTED` or `UNSUPPORTED` still counts. A citation that ends not verified stores why, as one of
> `parse`, `call-failed`, `deadline`, `missing-chunk`, `stopped` or `interrupted`. A reply with no
> leading verdict word is `parse`. The 45-second deadline and the verdicts are unchanged.

## R8 — Conversations

- **Decision:** a `conversation` record holds the owner, the turn counter and the handle counter.
  Content lives only in `answer` records, one per turn (data model).
  - A turn is claimed in one transaction across both records (data model, "Claiming a turn").
  - Handles continue from the conversation's `lastHandle`.
  - Each turn re-supplies every chunk cited in earlier turns, under its original handle, then
    adds the new chunks (FR-021). Earlier answers are given to the model as prior messages with
    their markers kept, but they are never sources.
  - Only the conversation's first actor may continue it. The turn limit defaults to 10 and is
    set by `IP_QA_MAX_TURNS`.
- **Why a counter record:** `QueryFilter` cannot read "the highest turn" atomically, and
  compare-and-set on the previous answer cannot reserve turn 1 or stop two turns racing. Slice 1
  solved the same problem for plans with its `target-counter` record.

## R9 — Transport to the UI

- **Decision:** `POST /api/qa/turns` claims a turn and answers with a server-sent-events stream
  (Hono's `streamSSE`, as slice 1's task log does). The stream stays open until level 3 ends or
  its deadline passes, then closes. A page loaded later reads the stored answer record.
- **Events:** `turn`, `sources`, `sentence`, `abstain`, `error`, `verdict`, `done`. Contract:
  [contracts/qa-surfaces.md](contracts/qa-surfaces.md).

## R10 — Records and storage

- **Decision:** add the record types `conversation` and `answer` to the record-store port and
  to the server's routing table. The built-in store keeps every type in one generic table, so no
  migration is needed. `startup-checks.ts` requires both types to have transactions and
  conditional writes, and to share one owning store.
- The answer record is created when the turn is claimed and updated by compare-and-set as it
  moves through its states (data model). It stores cited chunk text and references, never
  uncited fetched content (FR-010).
- **Audit:** one entry per question, from either actor, through slice 1's audited paths
  (`audited.ts` for the API, `registerAuditedTool` for MCP). The entry records the arguments,
  including the question text, as constitution principle III requires (data model).
- **Cache:** fetched items are cached in process memory for 10 minutes, keyed by source and item
  id. Live items are never cached.

## R11 — Design system

- **Fact:** spec 002 already ships a `Citation` state family with four states: supported,
  unsupported, checking, stale. Its FR-017 chip and hover card exist with no consumer until
  this slice.
- **Fact:** spec 002 FR-006 reserves the amber family (`warn`) for destructive markers.
  `Marker: destructive` uses it.
- **Gap:** FR-024 needs a fifth chip state, "not verified". US3 needs "version unknown". The
  uncited-sentence flag needs a marker.
- **Proposal (operator checkpoint OC-1; approved as proposed, 2026-12-09):**
  - `Citation: not-verified`: icon `CircleHelp`, hue `unknown`, rung `pale`.
  - "version unknown" and "as indexed": labels on the hover card, not new states.
  - `Marker: uncited`: icon `CircleDashed`, hue `unknown`, rung `mid`. Not amber: an uncited
    sentence is not destructive.
  - `scripts/check-tokens.mjs` must pass with these entries before the proposal goes to the
    operator.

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
- `source-fake`: scripted hits, versions, delays and failures. Two instances exercise fan-out,
  timeouts and fusion (FR-012 decision).
- `source-akashic`: recorded MCP responses, one per entry shape in R2, replayed through an
  in-process MCP server built with `@modelcontextprotocol/server`. An opt-in run against a real
  endpoint reads `IP_TEST_AKASHIC_*` from the environment only.
- `llm-openai`: recorded SSE fixtures served by a local HTTP stub. An opt-in run reads
  `IP_TEST_LLM_*`.
- Concurrency: two follow-ups sent at once to one conversation; exactly one claims the turn.
- Restart: a turn interrupted mid-stream is `failed` after start-up, and the conversation can
  continue.
- Playwright: the quickstart walk in both themes, against the fake LLM and fake sources.
