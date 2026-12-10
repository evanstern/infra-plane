---
id: TASK-18
title: Type-check test files in pnpm check
status: In Progress
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T03:40:00Z'
labels:
  - debt
  - cited-qa
dependencies: []
priority: high
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Finding F4. Every package tsconfig includes only src (packages/core/tsconfig.json:7), and pnpm check skips the web typecheck script (package.json:22, apps/web/package.json:9). Two real errors hide today: apps/web/test/citation-freshness.test.tsx:59 (TS2493) and packages/source-akashic/test/akashic.test.ts:153 (TS2379). The src-only pattern predates TASK-13.

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/010-typecheck-tests
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 pnpm check type-checks test files of every package and apps/server
- [ ] #2 pnpm check runs the web typecheck, including apps/web/test
- [ ] #3 The two known errors and any others found are fixed
- [ ] #4 CI fails on a type error in a test file
- [ ] #5 Spec phase: User Story 1 - A type error in a test file fails the check (Priority: P1)
- [ ] #6 Spec phase: User Story 2 - The existing test-file errors are fixed (Priority: P1)
- [ ] #7 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 1. Worktree nested under the session worktree.
<!-- SECTION:NOTES:END -->
