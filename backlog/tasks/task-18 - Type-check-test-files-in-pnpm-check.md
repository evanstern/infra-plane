---
id: TASK-18
title: Type-check test files in pnpm check
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T03:48:00Z'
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
- [x] #1 pnpm check type-checks test files of every package and apps/server
- [x] #2 pnpm check runs the web typecheck, including apps/web/test
- [x] #3 The two known errors and any others found are fixed
- [x] #4 CI fails on a type error in a test file
- [x] #5 Spec phase: User Story 1 - A type error in a test file fails the check (Priority: P1)
- [x] #6 Spec phase: User Story 2 - The existing test-file errors are fixed (Priority: P1)
- [x] #7 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 1. Worktree nested under the session worktree.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 1-3 dispatched as one recorded grouping (small sequential phases on the same files). Implementer: 5326c9f. Found 17 errors in packages+server tests and 1 in apps/web/test (the runbook estimated 26; the difference is unexplained and was not measured). Fixes: test-fixture cutOff fields, typed helpers, contract barrel re-exports identity harness types. No suppressions. dist/ output byte-identical (340 files). Evidence for AC#4: a deliberate TS2322 in a package test, a server test and a web test each made pnpm check exit 1; CI runs pnpm check. Orchestrator re-ran pnpm check: exit 0; tsconfig.test.json covers 83 test files.

E2E (orchestrator, fresh demo stack): light 12 passed, dark 12 passed.

spec-bridge sync: User Story 1 - A type error in a test file fails the check (Priority: P1): 3/3 · User Story 2 - The existing test-file errors are fixed (Priority: P1): 4/4 · Polish & Cross-Cutting Concerns: 1/1 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (User Story 1 - A type error in a test file fails the check (Priority: P1): 3/3 · User Story 2 - The existing test-file errors are fixed (Priority: P1): 4/4 · Polish & Cross-Cutting Concerns: 1/1). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
