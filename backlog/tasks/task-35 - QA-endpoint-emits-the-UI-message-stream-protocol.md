---
id: TASK-35
title: Q&A endpoint emits the UI message stream protocol
status: Done
assignee:
  - '@claude'
created_date: '2026-12-10T19:20:02Z'
updated_date: '2026-12-10T21:49:19Z'
labels:
  - qa
  - server
dependencies:
  - TASK-32
  - TASK-34
priority: medium
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0018. POST /api/qa/turns keeps its semantics and emits the AI SDK UI message stream (mapping table in the ADR) from an emitter in the API app; the core keeps its domain events and MCP parity (spec 017) holds; spec 014 lifecycle behaviour is re-proved; errors carry shared codes. Decision record: docs/decisions/task-30-chat-stack-and-monorepo.md.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 POST /api/qa/turns emits the UI message stream (v1 header, data frames, [DONE]) from an emitter in apps/api; core events and MCP parity unchanged
- [x] #2 The AI SDK's own reader accepts the composed app's stream for an answered turn with a late verdict, an abstained turn and a failing model
- [x] #3 Web conversation tests keep every assertion; spec 014 lifecycle tests pass; MCP Q&A tests untouched
- [x] #4 pnpm check and e2e green in CI with e2e specs unchanged
- [x] #5 Spec phase: User Story 1 - The stream is a valid UI message stream (Priority: P1)
- [x] #6 Spec phase: User Story 2 - The chat screen is unchanged (Priority: P1)
- [x] #7 Spec phase: User Story 3 - The stream's lifecycle is unchanged (Priority: P1)
- [x] #8 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec: specs/028-qa-ui-message-stream. One grouped sonnet dispatch (T001-T010): the wire format changes on both ends at once, so the tree is not green between phases. Orchestrator reviews, records the Dispatch line, opens one PR, merges when the four CI checks are green (runbook OC-2). OC-4: sentence-level data parts only; stop and ask if anything needs text-* chunks.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Spec: specs/028-qa-ui-message-stream

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

served= is the implementer's self-report (subagent transcripts are not readable in this container). One grouped dispatch, T001-T010. ai pinned exactly at 7.1.4 as a devDependency of apps/server (reader test only). Review accepted: stricter per-chunk metadata schemas; core declares its own QaEvent; web parser turns a repeated data-sentence into verdict events; an unknown stream error code reads as internal. Local: pnpm check 78/79 (store-postgres needs Docker, baseline); boundary faults for ai in core and contracts exit 1.

CI evidence (PR #34, head 291c348): check, e2e, gitleaks and deny-list green; 79/79 turbo tasks; 1193 passed, 4 skipped (main: 1167 passed, 4 skipped; +26 new tests in api, server, web and contracts). e2e specs unchanged.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
POST /api/qa/turns now emits the AI SDK UI message stream protocol v1 (start, data-sources, data-sentence, data-abstain, error, finish; [DONE]; v1 header) from a pure emitter in apps/api. Contracts carry the chunk schemas; the core keeps its own QaEvent and MCP parity holds; the web parser reads the new format with the reducer and screen untouched. The AI SDK's own reader (ai 7.1.4, test-only) accepts the stream. No text chunks were needed (OC-4). PR #34.
<!-- SECTION:FINAL_SUMMARY:END -->
