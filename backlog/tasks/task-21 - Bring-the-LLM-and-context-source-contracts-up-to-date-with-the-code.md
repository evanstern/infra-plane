---
id: TASK-21
title: Bring the LLM and context-source contracts up to date with the code
status: In Progress
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T04:28:00Z'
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
- [ ] #1 llm-provider-port.md and research R1 describe LlmStreamEnd and the finish-without-[DONE] rule
- [ ] #2 The LLM contract suite asserts stopReason for stop and length and accepts finish-without-[DONE]
- [ ] #3 cutOff is kept when a cut-off reply ends in abstain or failure, or the spec states why not
- [ ] #4 The context-source contract fails when an adapter rejects instead of stalling
- [ ] #5 Spec phase: Contract suites (US2, US4)
- [ ] #6 Spec phase: cutOff on abstention (US3)
- [ ] #7 Spec phase: Documents and polish (US1)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 2. Worktree nested under the session worktree.
<!-- SECTION:NOTES:END -->
