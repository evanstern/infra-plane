---
id: TASK-22
title: 'Markdown in answers: no uncited flag on headings, render or strip markdown'
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T04:40:00Z'
labels:
  - debt
  - cited-qa
dependencies: []
priority: medium
ordinal: 21000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Finding F10 (FR-024 drift). Heading-only and bold-only lines become uncited sentences (packages/core/src/domain/citation-checks.ts:74). The UI renders raw ** (apps/web/app/components/qa-conversation.tsx:80). The plain-sentences prompt rule is not enforced (packages/core/src/app/qa-prompts.ts:16).

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/016-answer-markdown
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Heading-only and bold-only lines are not flagged uncited
- [x] #2 Answer text shows no raw markdown markers
- [x] #3 Tests cover a bold heading, a markdown heading and an abbreviation such as e.g.
- [x] #4 Spec phase: Core and server — headings, abbreviations, the heading flag (US1, US3)
- [x] #5 Spec phase: Web — render the safe subset (US1, US2)
- [x] #6 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 2. Worktree nested under the session worktree.

OC-2 decided 2026-12-10 by the operator (asked in the sweep session): render a safe subset — bold, inline code and lists render; headings become plain section labels and are never flagged uncited; no raw HTML and no links from model text.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 1 = phase 1 (112b4a1, 6638adf); 33 tests ran red first. Two judgement calls accepted by the orchestrator. (1) A headings-only answer abstains no-support with retract true when a heading was already released, because its sentence events were already sent. (2) A '#' line carrying a marker also ends at its newline, as an ordinary sentence. Old records read heading as false.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 2 = phase 2 plus T007-T008 (recorded grouping). Commits b986b3e, 1ee07a2. New tests ran red first. renderInline in apps/web/app/lib/inline-markdown.ts returns React nodes and no HTML; a link renders as its text only. Headings render as data-slot=section-label; list items as data-slot=list-item. Spec 007 notes added after FR-024, SentenceEntry, and after the events table (not mid-table).

Merged origin/main (TASK-20, TASK-21, TASK-27). Orchestrator resolved conflicts in packages/core/src/app/qa.ts and qa-abstain.test.ts as a union: abstention counts non-heading sentences and passes TASK-21's cutOff. Gates: pnpm check green (954 passed, 4 skipped), deny-list and compose checks clean, e2e light 12/12 and dark 12/12 on a fresh demo stack. T009 ticked.

spec-bridge sync: Core and server — headings, abbreviations, the heading flag (US1, US3): 4/4 · Web — render the safe subset (US1, US2): 2/2 · Polish & Cross-Cutting Concerns: 3/3 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Core and server — headings, abbreviations, the heading flag (US1, US3): 4/4 · Web — render the safe subset (US1, US2): 2/2 · Polish & Cross-Cutting Concerns: 3/3). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
