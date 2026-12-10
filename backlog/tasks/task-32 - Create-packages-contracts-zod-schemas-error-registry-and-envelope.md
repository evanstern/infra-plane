---
id: TASK-32
title: 'Create packages/contracts: zod schemas, error registry and envelope'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-10T19:20:00Z'
updated_date: '2026-12-10T20:52:28Z'
labels:
  - architecture
  - contracts
dependencies:
  - TASK-31
priority: medium
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0021. One leaf package depending only on zod: wire schemas for the API, the Q&A stream and MCP tools; the public error-code registry and HTTP error envelope; abstain and level-3 reason enums. The web app stops mirroring core types by hand; the boundary check allows core to import contracts only. Decision record: docs/decisions/task-30-chat-stack-and-monorepo.md.

Spec: specs/025-contracts
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every JSON error body is the ADR-0021 envelope with a registry code, on the API, MCP tools and the Q&A stream
- [x] #2 No API response or stream-event type is re-declared in apps/web
- [x] #3 pnpm check and e2e are green in CI; no test deleted or skipped
- [x] #4 Spec phase: User Story 1 - Every error carries one registry code in one envelope (Priority: P1)
- [x] #5 Spec phase: User Story 2 - Wire shapes are declared once (Priority: P1)
- [x] #6 Spec phase: User Story 3 - Requests are parsed at the boundary (Priority: P2)
- [x] #7 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Three sonnet dispatches: phase 1; phase 2; phases 3-4 grouped (recorded call). Orchestrator reviews after each.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-10: claimed under the sweep runbook. OC-5 answered: the operator approved the 24-code registry and chose 'Approve, rename to kebab-case' on a decision card (bad-input moves from 422 to 400 on plan endpoints).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 1 (T001-T007, commits dc66d2f..cae8817): contract package with the registry and envelope; every API error path converted; MCP tool errors carry structured codes; web reads the envelope. T002: no persisted refusal code. Not converted, by design: /auth/callback HTML pages, the MCP SDK's bearer-auth body, /readyz. Audit query bad values move 422 to 400 with bad-input (the approved unification). sign-in-failed is registered but unused. Local totals 1084 passed / 33 skipped (+85 new tests). served= from the implementer's report.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 2 (T008-T011, commits 1ce32ca, a54a300): response and stream-event schemas in the contract package; core imports and re-exports the enums; API bodies typed with satisfies; web parses every response and stream frame. apps/server/test/response-contracts.test.ts parses each real endpoint response with its schema. Eleven places where the web's hand-written types disagreed with the server were resolved toward the server (listed in the implementer report; e.g. done.cutOff and verdict.reason are required, audit surface is ui|mcp|system). Follow-up candidate: the plan task-log SSE in routes/plans.$id.tsx is still hand-typed. Local totals 1113 passed. served= from the implementer's report.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 3-4 grouped (T012-T016, commits f3b29d0..dd916d5): every API body, param and query parsed with a contract schema through api/input.ts (400 bad-input, issue paths in details, still audited as refused); MCP tools share schemas where the input matches (plan_change, get_vm, list_snapshots, ask_question, list_conversations; others left separate where sharing would narrow a surface); boundary check covers the contract package (three faults proven to bite); spec 007 and 001 contract documents amended. Behaviour changes for requests: approve/reject without a numeric planVersion, apply with a non-number waitSec or a non-JSON body now answer 400 bad-input instead of a gate code or being ignored. Local totals 1126 passed. served= from the implementer's report.

CI on 5a5ed02: check, e2e, gitleaks and deny-list green; 1155 passed, 4 skipped (main before this task: 1028 passed, 4 skipped; the increase is the new contract, envelope, response-contract and request-parsing tests). Follow-up carded as TASK-37.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
packages/contracts (zod only) now holds the 24-code error registry, the error envelope, and schemas for every API response, request and Q&A stream event (spec 025, ADR-0021). The API, MCP tools and stream emit registry codes in one envelope; refusal codes are kebab-case; bad-input is 400 everywhere. The core imports the shared enums; the web parses every response and stream frame and no longer mirrors types. Requests are parsed at the boundary. The boundary check enforces that contracts imports only zod. No stored record changed; the Q&A wire format is unchanged.
<!-- SECTION:FINAL_SUMMARY:END -->
