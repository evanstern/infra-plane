# Implementation Plan: Cited Q&A over knowledge sources

**Branch**: `task-13-cited-qa` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/007-cited-qa/spec.md`

## Summary

Build infra-plane's second vertical slice: an operator or an agent asks questions in a
conversation, and each answer streams with checked citations from two real sources, Akashic and
live hypervisor state.

- Two new ports in the core, each with a contract suite, real adapters and a fake:
  - LLM provider (ADR-0006): `llm-openai` (plain `fetch`, Chat Completions) and `llm-fake`.
  - Context source (ADR-0015): `source-akashic` (MCP client), `source-hypervisor` (over the
    slice-1 hypervisor port) and `source-fake`.
- A query path in the core: query every source in parallel under deadlines, RRF fusion, fetch,
  chunk.
- App-owned citations (ADR-0010): handles unique per conversation, per-sentence release after
  level 1 and 2 checks, a background level-3 judge, abstention.
- Two new record types (ADR-0011): `answer`, one per turn, and `conversation`, a counter that
  reserves turn and handle numbers.
- Surfaces: a conversation page and a conversation list in the UI, an SSE endpoint, and four MCP
  tools.

No native provider citations (operator decision, 2026-12-09). No writes to any source.

Research: [research.md](research.md). Design: [data-model.md](data-model.md),
[contracts/](contracts/), [quickstart.md](quickstart.md).

## Technical Context

**Language/Version**: TypeScript 7.0 on Node 26, as slice 1

**Primary Dependencies**:

- Existing: Hono 5, React Router 8, React 19, Tailwind 4, zod 4, `@modelcontextprotocol/server`
  2.5.0.
- New: `@modelcontextprotocol/client` 2.5.0, in `source-akashic` only. No LLM SDK (R1).

**Storage**: PostgreSQL 18 through the built-in record store. New type `answer`; no migration (R10).

**Testing**: Vitest 5 contract and unit suites; recorded fixtures for the gateway and Akashic;
opt-in real runs from `IP_TEST_LLM_*` and `IP_TEST_AKASHIC_*`; Playwright for the quickstart walk.

**Target Platform**: unchanged (OCI image, Compose; ADR-0014)

**Project Type**: unchanged (one process serving UI, API and MCP)

**Performance Goals**:

- First answer token within 10 s for 90% of questions (SC-001).
- Level 3 finished or "not verified" within 60 s of the answer (SC-003).

**Constraints**:

- The core imports no vendor SDK and no MCP client (boundary check extended).
- No source content in durable storage beyond cited chunks (FR-010).
- No site data in the repository; Akashic and gateway addresses are configuration (R12).

**Scale/Scope**: two real sources, one gateway, conversations of up to 10 turns.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: still passes.*

- [x] **I. No site data:** fixtures use `example.internal` hosts, fake repository names and fake
      VM names. Gateway and Akashic addresses and credentials come from deployment
      configuration (R12). Real runs read `IP_TEST_*` from the environment only. The CI data scan
      runs on the PR.
- [x] **II. Ports and adapters:**
  - Two new ports, each exposing `capabilities()`: the LLM provider (`streaming`,
    `nativeCitations`) and the context source (`currentVersion`, `versionBasis`, `kind`).
  - Each has a contract suite that every adapter passes, real adapters and a fake.
  - The core degrades when a capability is missing: a source without `currentVersion` shows
    "version unknown".
  - No feature depends on one vendor: the baseline LLM adapter is OpenAI-compatible, and no
    vendor capability is used (FR-006).
  - `scripts/check-boundaries.mjs` adds `@modelcontextprotocol/client` to the imports the core
    may not have.
- [x] **III. Gate writes at the tool:** this slice adds no write outside infra-plane's own
      records, so no new `plan_change` action. Every tool call, including `ask_question`, is
      audited with the caller's key and arguments (data model).
- [x] **IV. Cite or abstain:**
  - Sources are queried in place. The answer record keeps only the cited chunk text, which the
    principle requires a handle to map to; nothing uncited is stored (FR-010).
  - Handles map to source, item id, reference at version and cited text (data model).
  - Levels 1 and 2 run before display, per sentence; level 3 runs in the background on every
    answer. Results show on each chip.
  - The system abstains when nothing supports an answer, and retracts a finished answer whose
    citations all failed or that has none (R6).
- [x] **V. Vertical slice:** one task (TASK-13), one spec, one PR. UI, API, MCP tools, records,
      audit, contract suites, docs and ADR-0015 land together. No read-only stub stands in for a
      later write path; this slice has none.

## Operator checkpoints

- **OC-0 (before the tasks phase): accept ADR-0015.** The source port gains `capabilities()`, a
  deadline on `fetch` and `currentVersion`, and staleness is measured "as indexed" for indexing
  engines. This changes ADR-0007's contract, so ADR-0015 supersedes it on acceptance. It is
  drafted in this PR. **Accepted by the operator, 2026-12-09;** ADR-0007 is marked superseded.
- **OC-1 (before the UI tasks): the citation states.** R11 proposes `Citation: not-verified`,
  hover-card labels "version unknown" and "as indexed", and `Marker: uncited`, none of them
  amber. Colour vocabulary is the operator's decision (TASK-10 precedent). **Approved by the
  operator as proposed, 2026-12-09.**
- **OC-2 (before merge): a real run.** One conversation against the real gateway and Akashic,
  with the result recorded on TASK-13. Fixtures cannot prove the real wire formats or whether a
  real model obeys the live-state rule.
- **Spec amendment, recorded here:** the conversation needs a small counter record (data model).
  The spec's Key Entities line is amended to say so.

## Project Structure

### Documentation (this feature)

```text
specs/007-cited-qa/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── llm-provider-port.md
│   ├── context-source-port.md
│   └── qa-surfaces.md
└── tasks.md             # /speckit-tasks (next phase)
```

### Source Code (repository root)

```text
packages/
├── core/
│   ├── src/ports/            # + llm-provider.ts, context-source.ts; record-store.ts gains "answer"
│   ├── src/domain/           # + handles.ts, sentences.ts (splitter, marker parser, level 1–2), rrf.ts, chunk.ts
│   ├── src/app/              # + qa.ts (ask, follow-up, judge, freshness, list), qa-prompts.ts
│   └── test/contract/        # + llm-provider.ts, context-source.ts
├── llm-openai/               # new: Chat Completions over fetch + SSE parser
├── llm-fake/                 # new: scripted streams and verdicts
├── source-akashic/           # new: MCP client adapter
├── source-hypervisor/        # new: live-state source over HypervisorPort
└── source-fake/              # new: scripted hits, versions, delays
apps/
├── server/src/api/qa.ts      # new: SSE turn endpoint, conversations, freshness
├── server/src/mcp/tools/qa.ts # new: four tools
├── server/src/config.ts      # + R12 variables
├── server/src/record-types.ts # + "conversation", "answer"
└── web/app/routes/           # + ask.tsx (conversation page), ask.$id.tsx, conversations.tsx
deploy/compose.demo.yaml      # + fake LLM and fake source settings
docs/deploy.md                # + gateway and Akashic configuration; warning on secrets in questions
docs/adr/0015-context-source-port-versions.md # Accepted; supersedes ADR-0007
```

**Structure Decision**: one package per adapter, as slice 1. `source-hypervisor` depends on the
core only, so the live source works with any hypervisor adapter.

## Complexity Tracking

| Choice                                    | Why Needed                                                              | Simpler Alternative Rejected Because                                 |
| ----------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Five new packages                         | Principle II: a real adapter and a fake per port, mechanical boundaries | Folders in one package cannot keep the MCP client out of the core    |
| Sentence buffering before display         | FR-022 needs levels 1–2 before anything shows                           | Streaming raw tokens would show citations before they are checked    |
| `capabilities()` and `currentVersion` added to the source port (ADR-0015) | FR-009 and US3 need a source's current version                          | Re-running `fetch` for staleness copies content again and costs more |

## Dispatch

Implementation runs on the `sonnet` tier per `.claude/model-tiers.json`. The spec, research and
contracts settle the judgment calls. Escalation to `opus` is an operator checkpoint.
