---
id: TASK-25
title: >-
  Q&A web fixes: keyboard-reachable source link, scoped live region, ask hang,
  tokens
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T05:04:00Z'
labels:
  - debt
  - cited-qa
dependencies:
  - TASK-17
  - TASK-22
priority: medium
ordinal: 24000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F15, F16, F25 and F26d. The hover card renders in a portal, so Tab never reaches Open original (apps/web/app/components/ds/citation-chip.tsx:113). The whole answer is aria-live (apps/web/app/components/qa-conversation.tsx:144). ask() never settles if the stream ends before a turn event (apps/web/app/lib/qa-session.ts:57). Arbitrary values and inline colours (apps/web/app/components/ds/citation-chip.tsx:102). useFreshness runs per sentence (apps/web/app/components/qa-conversation.tsx:77).

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/019-qa-web-fixes
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A keyboard user can reach and open the source link; a test covers it
- [x] #2 Only status lines are live regions; verdict changes do not re-announce the answer
- [x] #3 ask() rejects when the stream ends without a turn event; a test covers it
- [x] #4 Q&A components use design tokens, and freshness is fetched once per answer
- [x] #5 Spec phase: Keyboard popover and live regions (US1, US2)
- [x] #6 Spec phase: ask() hang, freshness once, tokens (US3, US4)
- [x] #7 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 3. Worktree nested under the session worktree.

OC-6 decided 2026-12-10 by the operator (asked in the sweep session): Enter or Space on a focused chip opens a focus-trapped popover with the source link; Escape closes it and returns focus to the chip; mouse hover keeps today's behaviour.

Advisor: phase=unscheduled-spec-018-019-review served=claude-fable-5-2 outcome=adopted
Spec 019 amended before dispatch: hover card opens on pointer only (focus and Escape-return open nothing); popover labelled; one persistent sr-only status per turn announces 'Answer finished.'; grid-cols-[max-content_1fr] named as a second token exception; SentenceText gains an optional freshness prop; submit's busy reset checked; e2e only hovers chips. Recorded deviation from F25's wording: inline styles keep var() token references (the status-badge pattern), not colour literals. tokens.css @theme is a footprint addition.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch 1 = phase 1, T001-T004 (~96k tokens). Commits dc9f1a9, ff4ca28. Red runs: T001 7 failed before T002; T003 4 failed before T004. Deviations: the old 'opens on keyboard focus' chip test removed (OC-6 forbids it) and two stale-badge tests switched from Tab to hover; CitationCard plus a shared CARD_CLASS; the align-[2px] comment landed early. pnpm check failed only on the runbook's biome format, which came from main (fixed on main at 2554d48).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch 2 = phase 2 plus T009, T005-T009. Commits 0d53b3c, 63a0426. Red runs: T005 failed before the fix (re-confirmed by reverting qa-session.ts); T007 failed with 2 loadFreshness calls instead of 1. Built CSS checked: h-4.5=18px, gap-0.75=3px, w-85=340px, max-w-card=90vw, max-w-answer=66ch, leading-answer=1.7. Both tests were written before either fix, so the T005 test rides 63a0426. pnpm check exit 0 (967 passed, 4 skipped).

Orchestrator gates: pnpm check exit 0 (967 passed, 4 skipped), deny-list and compose clean, e2e light 12/12 and dark 12/12 on a fresh demo stack (e2e hovers chips; hover still opens the card). T010 ticked.

spec-bridge sync: Keyboard popover and live regions (US1, US2): 4/4 · ask() hang, freshness once, tokens (US3, US4): 4/4 · Polish & Cross-Cutting Concerns: 2/2 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Keyboard popover and live regions (US1, US2): 4/4 · ask() hang, freshness once, tokens (US3, US4): 4/4 · Polish & Cross-Cutting Concerns: 2/2). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
