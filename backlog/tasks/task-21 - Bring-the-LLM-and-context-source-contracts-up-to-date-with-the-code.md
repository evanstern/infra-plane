---
id: TASK-21
title: Bring the LLM and context-source contracts up to date with the code
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T04:31:00Z'
labels:
  - debt
  - cited-qa
dependencies:
  - TASK-16
priority: medium
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F8 and F9. contracts/llm-provider-port.md still says AsyncIterable<string> and that a stream without [DONE] is Invalid (specs/007-cited-qa/contracts/llm-provider-port.md:32); research R1 says the same. The LLM contract suite checks neither stopReason nor finish-without-[DONE] (packages/core/test/contract/llm-provider.contract.ts:1). cutOff is recorded only on the answered path (packages/core/src/app/qa.ts:576). The context-source contract withDeadline maps any rejection to timeout (packages/core/test/contract/context-source.contract.ts:25).

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/015-contract-catch-up
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 llm-provider-port.md and research R1 describe LlmStreamEnd and the finish-without-[DONE] rule
- [x] #2 The LLM contract suite asserts stopReason for stop and length and accepts finish-without-[DONE]
- [x] #3 cutOff is kept when a cut-off reply ends in abstain or failure, or the spec states why not
- [x] #4 The context-source contract fails when an adapter rejects instead of stalling
- [x] #5 Spec phase: Contract suites (US2, US4)
- [x] #6 Spec phase: cutOff on abstention (US3)
- [x] #7 Spec phase: Documents and polish (US1)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 2. Worktree nested under the session worktree.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Implementer (T001-T008, ~113k tokens, 49 assistant turns on claude-sonnet-5-5): commits c206c9b, fd45cb7, 6dea71a. T004 proof by temporary breaks (reverted): llm-openai ignoring finish_reason length and requiring [DONE] each failed its new test; source-fake rejecting when slow failed both slow tests with rejected!=timeout. T005 red run: 4 qa-abstain failures before T006. Deviation: real source adapters (hypervisor, akashic) reject Unreachable at the deadline they are given, legal under the contract, so the slow tests give the adapter a far (30 s) deadline and the caller a 100 ms one; no adapter code changed. Only abstain() gained cutOff; the early NO_SUPPORTED_ANSWER path records false because the loop closes the stream with stop.

spec-bridge sync: Contract suites (US2, US4): 4/4 · cutOff on abstention (US3): 2/2 · Documents and polish (US1): 2/2 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Contract suites (US2, US4): 4/4 · cutOff on abstention (US3): 2/2 · Documents and polish (US1): 2/2). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
