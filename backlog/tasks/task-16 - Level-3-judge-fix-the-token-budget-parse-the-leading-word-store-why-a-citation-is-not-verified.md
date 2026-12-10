---
id: TASK-16
title: >-
  Level-3 judge: fix the token budget, parse the leading word, store why a
  citation is not verified
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T06:18:00Z'
labels:
  - debt
  - cited-qa
dependencies: []
priority: high
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Finding F1. The judge sends max_tokens 8 (packages/core/src/app/qa-judge.ts:15) and needs an exact one-word reply (packages/core/src/app/qa-prompts.ts:69). A real gateway replay on 2026-12-09 returned "", "" and "UNSUPPORT", all with finish_reason max_tokens, and about 2,200 prompt tokens. So about half of real chips end not-verified. The record keeps no reason (packages/core/src/domain/answer.ts:80). The adapter always sends max_tokens (packages/llm-openai/src/adapter.ts:73), and an empty reply throws Invalid (packages/llm-openai/src/adapter.ts:183).

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/011-judge-budget-reason
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Judge token budget is configurable with a default of at least 64
- [x] #2 parseJudgeVerdict accepts a leading SUPPORTED or UNSUPPORTED word followed by other text
- [x] #3 Each citation stores a level-3 reason: parse, call-failed, deadline or missing-chunk
- [x] #4 An empty judge reply counts as not-verified with reason parse, without an Invalid error
- [x] #5 Spec 007 R7 and data-model are amended; a real-gateway replay is recorded on the card
- [x] #6 Spec phase: Core — reason type, budget, parse, producers (US1, US2, US3 core side)
- [x] #7 Spec phase: OpenAI adapter — empty reply, max_tokens finish (US4)
- [x] #8 Spec phase: Server — config, wiring, MCP (US1, US3)
- [x] #9 Spec phase: Web — the chip shows the reason (US3)
- [x] #10 Spec phase: Spec 007 amendments and polish
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 1. Worktree nested under the session worktree.

Advisor: phase=unscheduled-spec-011-review served=claude-fable-5-2 outcome=adopted

Advisor review adopted before dispatch: deadline-aborted throws count as deadline, not call-failed; Phase 1 gate scoped to core (server compiles from Phase 3); web citation type's reason is required; invariant worded for old records; LLM port contract gains an empty-reply note (FR-012). deploy/ examples left out (compose.yaml is TASK-14's; no example lists Q&A variables): recheck after TASK-14 merges. Spec 010, 011 and 013 were hand-authored to the speckit template shape rather than run through the speckit skills; artifacts complete.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 1 = phases 1-2 (recorded grouping: Phase 2 small and disjoint). Commits d2433a2, 66511c5. Core + llm-openai tests 387 passed; tsc clean. A throw at or after the judge deadline (5 ms slack) records deadline, not call-failed; both cases tested.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 2 = phase 3 (f723b36). IP_QA_JUDGE_MAX_TOKENS (16-4096, default 256) wired through QaPorts.judgeMaxTokens (required); MCP get_answer and the review API carry level3Reason; ask_question returns null while checking. pnpm check green.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 3 = phases 4-5 T012-T015 (recorded grouping: the amendments are short prose). Commits dcd3cc3, 9cf1184. The web citation type's level3Reason is required; the reason-text map is in apps/web/app/lib/qa-reason-text.ts; spec 007 R7, data-model, qa-surfaces and llm-provider-port got dated notes. The token report count refreshed (46 to 47 files).

Orchestrator gates: pnpm check exit 0; deny-list and check-compose clean; e2e on a fresh demo stack, light 12 passed and dark 12 passed.

Real-gateway run 2026-12-10 (demo stack with the local real-services override, judge budget 256 by default, 4 questions): 55 citations. 41 supported, 9 unsupported, 5 not verified. Every not-verified reason was parse (5); no call-failed, deadline or missing-chunk. All 4 answers answered. Before this change, about half the real chips ended not verified.

Native provider citations (OC-1 trigger), orchestrator reading: about 9% not verified, all parse. This does not by itself call for revisiting native citations. The parse residue (replies with no leading verdict word) is a prompt-tuning candidate. Final call is the operator's.

spec-bridge sync: Core — reason type, budget, parse, producers (US1, US2, US3 core side): 6/6 · OpenAI adapter — empty reply, max_tokens finish (US4): 2/2 · Server — config, wiring, MCP (US1, US3): 3/3 · Web — the chip shows the reason (US3): 2/2 · Spec 007 amendments and polish: 4/4 — status In Progress → Done

Native-citations call (OC-1), 2026-12-10, by the operator: no native provider citations; they stay deferred. The real-gateway run showed 5 of 55 citations not verified (about 9%), all for reason parse, so the revisit trigger did not fire. The parse residue is a prompt-tuning candidate. Recorded in docs/design/qa-debt-sweep-2026-12-10-runbook.md (OC-1, commit 327a053).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Core — reason type, budget, parse, producers (US1, US2, US3 core side): 6/6 · OpenAI adapter — empty reply, max_tokens finish (US4): 2/2 · Server — config, wiring, MCP (US1, US3): 3/3 · Web — the chip shows the reason (US3): 2/2 · Spec 007 amendments and polish: 4/4). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
