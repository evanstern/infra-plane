---
id: TASK-19
title: 'Akashic adapter: strip URL credentials from citation links, bound list_repos'
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T03:44:00Z'
labels:
  - debt
  - cited-qa
dependencies: []
priority: medium
ordinal: 18000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F5 and F18. webBase keeps https://user:token@host URLs (packages/source-akashic/src/index.ts:61) and they become stored citation URLs (packages/source-akashic/src/index.ts:191). list_repos runs inside every fetch deadline and its failure is not cached (packages/source-akashic/src/index.ts:157).

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/013-akashic-url-hardening
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Citation URLs never contain a username or password; a test covers a credentialed clone URL
- [x] #2 list_repos has its own short deadline and a cached failure, so a stalled call cannot exhaust a fetch deadline
- [x] #3 Tests cover both
- [x] #4 Spec phase: User Story 1 - A citation link never carries a credential (Priority: P1)
- [x] #5 Spec phase: User Story 2 - A stalled `list_repos` cannot exhaust a fetch (Priority: P1)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 1. Worktree nested under the session worktree.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 1-2 dispatched as one recorded grouping (same files, small). Implementer: c9b9123, ed55c7a. webBase now built on URL (protocol, host, path only). list_repos: own 2 s deadline (or the fetch deadline if earlier), failure cached 30 s, one shared in-flight call. 7 tests added (credentialed, username-only, unparsable, plain URL; stall, failure retry interval, shared call, short deadline); 6 ran red first. Orchestrator re-ran pnpm check: exit 0. No apps/ change, so no e2e.

spec-bridge sync: User Story 1 - A citation link never carries a credential (Priority: P1): 3/3 · User Story 2 - A stalled `list_repos` cannot exhaust a fetch (Priority: P1): 4/4 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (User Story 1 - A citation link never carries a credential (Priority: P1): 3/3 · User Story 2 - A stalled `list_repos` cannot exhaust a fetch (Priority: P1): 4/4). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
