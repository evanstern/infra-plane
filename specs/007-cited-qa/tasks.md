# Tasks: Cited Q&A over knowledge sources

**Input**: Design documents from `specs/007-cited-qa/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md),
[ADR-0015](../../docs/adr/0015-context-source-port-versions.md)

**Tests**: The constitution requires a contract suite for every port and adapter (Principle II)
and visible citation validation (Principle IV). Tests are listed first in each phase and MUST
fail before the implementation they cover exists.

**Operator checkpoints**: OC-1 (citation states) gates every task marked **[OC-1]**. OC-2 (a real
run) gates the merge. See [plan.md](plan.md#operator-checkpoints).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story a task serves (US1–US4).
- Paths are relative to the repository root.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: the new packages and tooling every later task builds on.

- [x] T001 [P] Scaffold packages with `package.json`, `tsconfig.json`, `src/index.ts` and a Vitest project: `packages/llm-openai`, `packages/llm-fake`, `packages/source-akashic`, `packages/source-hypervisor`, `packages/source-fake`; add each to the solution `tsconfig.json`
- [x] T002 Add `@modelcontextprotocol/client` 2.5.0 to `packages/source-akashic` only; update `pnpm-lock.yaml`
- [x] T003 Extend `scripts/check-boundaries.mjs`: `packages/core` may not import `@modelcontextprotocol/client` or any new adapter package; `source-hypervisor` may import `@infra-plane/core` only

**Checkpoint**: `pnpm check` is green; the boundary check fails on a deliberate import of the MCP client from `packages/core`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: the two new ports, their suites and fakes, the record types, the domain primitives
and configuration. No user story can start before this phase is done.

### Ports and contract suites (tests first)

- [x] T004 [P] Define the LLM provider port (`capabilities`, `stream`, `complete`, `ChatMessage`, `CompletionRequest`) in `packages/core/src/ports/llm-provider.ts` per `contracts/llm-provider-port.md`; export it from `packages/core/src/ports/index.ts`
- [x] T005 [P] Define the context-source port (`capabilities`, `search`, `fetch`, `currentVersion` and their types) in `packages/core/src/ports/context-source.ts` per `contracts/context-source-port.md`; export it
- [x] T006 [P] Write the LLM provider contract suite as an exported function taking an adapter factory in `packages/core/test/contract/llm-provider.contract.ts`; export it from `packages/core/test/contract/index.ts`
- [x] T007 [P] Write the context-source contract suite in `packages/core/test/contract/context-source.contract.ts`; export it

### Fakes

- [x] T008 [P] Implement `llm-fake`: scripted streams chosen by prompt match, scripted judge verdicts, injectable delay, truncation and failure; run the LLM contract suite against it in `packages/llm-fake/test/contract.test.ts`
- [x] T009 [P] Implement `source-fake`: scripted hits, items, versions, delays and failures, plus a control port (bump an item's version, make the source slow or down) like `hypervisor-fake`'s; run the context-source contract suite against it in `packages/source-fake/test/contract.test.ts`

### Records

- [x] T010 Add `"conversation"` and `"answer"` to `RecordType` in `packages/core/src/ports/record-store.ts` and to `RECORD_TYPES` in `apps/server/src/record-types.ts`
- [x] T011 Write tests, then extend `packages/core/src/app/startup-checks.ts`: `conversation` and `answer` require transactions and conditional writes and must share one owning store, in `packages/core/test/startup-checks.test.ts`
- [x] T012 [P] Define the answer and conversation record schemas (version 1) and their zod validators per `data-model.md` in `packages/core/src/domain/answer.ts`

### Domain primitives (tests first)

- [x] T013 [P] Unit-test then implement Reciprocal Rank Fusion (k = 60, ranks only) in `packages/core/test/rrf.test.ts` and `packages/core/src/domain/rrf.ts`
- [x] T014 [P] Unit-test then implement chunking (about 1,200 characters, 200 overlap, paragraph and line boundaries, 3 per document item ranked by query-word count; live items whole-row and uncapped) in `packages/core/test/chunk.test.ts` and `packages/core/src/domain/chunk.ts`
- [x] T015 [P] Unit-test then implement handle allocation (continue from `lastHandle`, never reuse, carry cited handles, 16-chunk budget with at most 12 carried) in `packages/core/test/handles.test.ts` and `packages/core/src/domain/handles.ts`
- [x] T016 [P] Unit-test then implement the sentence splitter and marker parser (exact `[Sn]` only; malformed forms stay text) in `packages/core/test/sentences.test.ts` and `packages/core/src/domain/sentences.ts`
- [x] T017 Unit-test then implement levels 1 and 2 per sentence (drop unsupplied markers, flag uncited, quote match of 12+ characters after normalisation) in `packages/core/test/citation-checks.test.ts` and `packages/core/src/domain/citation-checks.ts`

### Configuration

- [x] T018 Write tests, then add the R12 variables to `apps/server/src/config.ts` (`IP_LLM_*`, `IP_AKASHIC_*`, `IP_SOURCE_DEADLINE_MS`, `IP_QA_MAX_TURNS`; `_FILE` for secrets; errors never print values) in `apps/server/test/config.test.ts`
- [x] T019 Wire the LLM adapter and the sources (fake or real by configuration; live source always on) into the composition root in `apps/server/src/app.ts`; add a test that every configured LLM adapter declares `nativeCitations: false` in `apps/server/test/qa-wiring.test.ts`

**Checkpoint**: both port suites pass on the fakes; record types are routed and checked at start-up; every domain primitive has passing tests.

---

## Phase 3: User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP

**Goal**: an operator or agent asks in a conversation and gets a streamed answer with checked
citations from Akashic and live state.

**Independent Test**: spec US1, against `llm-fake` and `source-fake`.

### Tests for User Story 1

- [x] T020 [P] [US1] Test the query path: parallel fan-out under deadlines, RRF, top-8 fetch, chunk budget, a slow source abandoned within 200 ms of its deadline, in `packages/core/test/qa-query.test.ts`
- [x] T021 [P] [US1] Test turn claiming: turn 1 creates the conversation; a follow-up claims turn N+1; two concurrent follow-ups yield one 409; another actor gets 403; the limit gives 409, in `packages/core/test/qa-claim.test.ts`
- [x] T022 [P] [US1] Test the answer stream end to end in the core: sentences released only after levels 1–2, uncited flags, the answer record written through its states, handles continued and carried on a follow-up (SC-007), in `packages/core/test/qa-answer.test.ts`
- [x] T023 [P] [US1] Test level 3: verdicts per citation, concurrency 4, deadline turns open citations into not-verified, record updated by compare-and-set, in `packages/core/test/qa-judge.test.ts`
- [x] T024 [P] [US1] Test the restart sweep: `streaming` → `failed` and the conversation freed; stale `level3: running` → `deadline`, in `packages/core/test/qa-restart.test.ts`

### Adapters for User Story 1

- [x] T025 [P] [US1] Implement `llm-openai`: `fetch` to `/chat/completions`, SSE parser, deadline abort, error mapping per R1; run the LLM contract suite against recorded SSE fixtures served by a local stub, and an opt-in real run from `IP_TEST_LLM_*`, in `packages/llm-openai/src/` and `packages/llm-openai/test/`
- [x] T026 [P] [US1] Implement `source-akashic` per R2 (search, fetch for code, document and curated entries, `currentVersion`, link building from `list_repos`); run the context-source suite against recorded responses replayed by an in-process MCP server, and an opt-in real run from `IP_TEST_AKASHIC_*`, in `packages/source-akashic/src/` and `packages/source-akashic/test/`
- [x] T027 [P] [US1] Implement `source-hypervisor` per R3 (inventory, node and VM items; word matching; read-time versions); run the context-source suite against it over `hypervisor-fake` in `packages/source-hypervisor/src/` and `packages/source-hypervisor/test/`

### Implementation for User Story 1

- [x] T028 [US1] Implement the query path (route to all sources, fan-out, RRF, fetch with the 10-minute cache, chunking; live items never cached) in `packages/core/src/app/qa-query.ts`
- [x] T029 [US1] Write the prompts (system rule for `[Sn]` markers, the `live` label and live-wins rule, `NO_SUPPORTED_ANSWER`; judge prompt) in `packages/core/src/app/qa-prompts.ts`
- [x] T030 [US1] Implement turn claiming and the answer operation (claim, query, stream, per-sentence release, record states, conversation release) in `packages/core/src/app/qa.ts`
- [x] T031 [US1] Implement the level-3 judge (purpose `judge`, concurrency 4, 45 s deadline) in `packages/core/src/app/qa-judge.ts`
- [x] T032 [US1] Add the restart sweep to start-up in `packages/core/src/app/startup-checks.ts` or a sibling, called from `apps/server/src/index.ts`
- [x] T033 [US1] Implement `POST /api/qa/turns` with `streamSSE`, audited through `audited.ts`, with the refusals and events of `contracts/qa-surfaces.md`, in `apps/server/src/api/qa.ts`; test it in `apps/server/test/qa-api.test.ts`
- [x] T034 [US1] Implement the MCP tool `ask_question` through `registerAuditedTool` in `apps/server/src/mcp/tools/qa.ts`; register it in `apps/server/src/mcp/server.ts`; test it in `apps/server/test/mcp-qa.test.ts`
- [x] T035 [US1] [OC-1] Add the approved citation states (`Citation: not-verified`, `Marker: uncited`) to `apps/web/app/lib/states.ts`; run `pnpm tokens`
- [x] T036 [US1] [OC-1] Build the conversation page `apps/web/app/routes/ask.tsx` and `ask.$id.tsx`: question box, streamed sentences with `citation-chip.tsx` chips, uncited markers, follow-ups, turn-limit and running-turn messages; add the routes to `apps/web/app/routes.ts` and the sidebar
- [x] T037 [US1] [OC-1] Extend the citation hover card in `apps/web/app/components/ds/citation-chip.tsx` with source, version, last-updated time, link, "as of" for live and "as indexed" for indexing sources

**Checkpoint**: US1 works alone with fakes: a two-turn conversation in the UI and over MCP, chips resolve, every call audited.

---

## Phase 4: User Story 2 - Abstain instead of guessing (Priority: P1)

**Goal**: no hits, no support, failed citations or downed sources produce an abstention, never an
uncited answer.

**Independent Test**: spec US2.

### Tests for User Story 2

- [x] T038 [P] [US2] Test each abstain reason: `no-hits` (no model call), `no-support` (`NO_SUPPORTED_ANSWER`), `all-citations-failed` and `uncited` (late, with `retract: true`), `sources-down`, in `packages/core/test/qa-abstain.test.ts`
- [x] T039 [P] [US2] Test that a timed-out source is named in `sources` and the answer uses the others (SC-005), in `packages/core/test/qa-partial.test.ts`

### Implementation for User Story 2

- [x] T040 [US2] Implement early and late abstention and retraction in `packages/core/src/app/qa.ts`; record `retracted` and `abstainReason`
  - Audit result: Phase 3 already implemented every reason, both timings, `retract`, and the stored `retracted` and `abstainReason`. No code change was needed. T038 and T039 now test it.
- [x] T041 [US2] Return abstentions and retractions from `ask_question` and the GET routes in `apps/server/src/mcp/tools/qa.ts` and `apps/server/src/api/qa.ts`
  - Done for `ask_question` and `POST /api/qa/turns`. The GET routes return abstentions and retractions too (T049, T050).
- [x] T042 [US2] [OC-1] Show abstentions, retraction and the searched and timed-out source list on the conversation page in `apps/web/app/routes/ask.$id.tsx`

**Checkpoint**: US2 works on top of US1; no test path shows an uncited answer as fact (SC-004).

---

## Phase 5: User Story 3 - Know when a citation is stale (Priority: P2)

**Goal**: a chip shows stale, version unknown or as-of, from each source's current version.

**Independent Test**: spec US3, bumping a `source-fake` item's version.

### Tests for User Story 3

- [x] T043 [P] [US3] Test freshness: same version → fresh; different → stale with both versions; `known: false` → version unknown; live → as-of, in `packages/core/test/qa-freshness.test.ts`

### Implementation for User Story 3

- [x] T044 [US3] Implement the freshness operation (one `currentVersion` call per cited ref, under the source deadline) in `packages/core/src/app/qa-freshness.ts`
- [x] T045 [US3] Implement `GET /api/qa/answers/:id/freshness` in `apps/server/src/api/qa.ts`; test it in `apps/server/test/qa-api.test.ts`
- [x] T046 [US3] [OC-1] Load freshness lazily when a hover card opens and show the stale badge or "version unknown" in `apps/web/app/components/ds/citation-chip.tsx`

**Checkpoint**: US3 works on top of US1.

---

## Phase 6: User Story 4 - Review what was asked and cited (Priority: P3)

**Goal**: past conversations, their turns, and every citation's final state.

**Independent Test**: spec US4.

### Tests for User Story 4

- [x] T047 [P] [US4] Test listing and reading: operator sees all conversations, an agent only its key's, turns in order, retracted turns shown as abstentions, in `packages/core/test/qa-review.test.ts`

### Implementation for User Story 4

- [x] T048 [US4] Implement list and read operations over the `conversation` and `answer` records in `packages/core/src/app/qa-review.ts`
- [x] T049 [US4] Implement `GET /api/qa/conversations` and `GET /api/qa/conversations/:id` in `apps/server/src/api/qa.ts`
- [x] T050 [US4] Implement the MCP tools `get_answer`, `list_conversations` and `get_conversation` in `apps/server/src/mcp/tools/qa.ts`; test them in `apps/server/test/mcp-qa.test.ts`
- [x] T051 [US4] [OC-1] Build the conversation list `apps/web/app/routes/conversations.tsx` and link each entry to `ask.$id.tsx`

**Checkpoint**: all four stories work; the quickstart fake walk passes by hand.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [x] T052 [P] Add the fake LLM and a fake document source to `deploy/compose.demo.yaml`, with a scripted demo corpus using placeholder names only
- [x] T053 [P] Add the demo helper `pnpm demo:qa <bump-version|slow|down|up> <item or source>` talking to the fake source's control port in `scripts/demo-qa.mjs`
- [x] T054 Write the Playwright walk of quickstart section 1 in both themes in `e2e/qa.spec.ts`, and run it in CI
- [x] T055 [P] Update `docs/deploy.md`: gateway and Akashic variables, the judge model, deadlines, the turn limit, and a warning that question text is kept in the audit log for good
- [x] T056 [P] Update `README.md` with what slice 2 does and add ADR-0015 to its ADR list
- [x] T057 Run the first-token check for SC-001 (fake model and sources with configured network delay) in `apps/server/test/perf-qa.test.ts`
- [x] T058 Run `pnpm check`, the e2e walks, `bash scripts/check-denylist.sh` and the boundary check; record results in the PR
- [ ] T060 FR-033: raise the answer length limit to 4000 tokens; carry the model's stop reason through the LLM port; mark a cut-off answer in the answer record, the SSE `done` event, the MCP tools and the UI notice; tests first
- [ ] T059 OC-2: run quickstart section 2 against the real gateway and Akashic; record served model names and results on TASK-13

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup. Blocks every user story.
- **US1 (Phase 3)**: depends on Foundational. T035–T037 also wait for OC-1.
- **US2 (Phase 4)**: depends on US1's answer operation (T030).
- **US3 (Phase 5)**: depends on US1's adapters (T025–T027) and records; can run in parallel with US2.
- **US4 (Phase 6)**: depends on US1's records; can run in parallel with US2 and US3.
- **Polish (Phase 7)**: depends on all stories. T059 gates the merge.

### Within each story

- Tests first; they must fail before implementation.
- Domain before application operations; operations before API and MCP; API before UI.

### Parallel opportunities

- Phase 2: the port definitions (T004, T005), the suites (T006, T007), the fakes (T008, T009), the domain primitives (T013–T016) and the schemas (T012) together.
- US1: the three real adapters (T025–T027) in parallel with the core operation tests (T020–T024).
- US3 and US4 alongside US2.

## Implementation Strategy

This slice merges as one PR (constitution Principle V). The phases are internal checkpoints,
not PR boundaries. Every task is dispatched to the `sonnet` implementer tier; each dispatch is
recorded on TASK-13 as a `Dispatch:` line. UI tasks marked [OC-1] are not dispatched until the
operator approves the citation states.
