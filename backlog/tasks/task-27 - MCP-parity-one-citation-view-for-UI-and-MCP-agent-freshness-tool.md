---
id: TASK-27
title: 'MCP parity: one citation view for UI and MCP, agent freshness tool'
status: In Progress
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T04:30:00Z'
labels:
  - debt
  - cited-qa
dependencies: []
priority: medium
ordinal: 26000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F19 and F20 (FR-031). ask_question builds citations inline with .slice(0, 300) (apps/server/src/mcp/tools/qa.ts:55) instead of citationView (packages/core/src/app/qa.ts:167). The contract promises agents freshness of their own answers (specs/007-cited-qa/contracts/qa-surfaces.md:110) but no MCP tool exposes it.

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/017-mcp-parity
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 ask_question uses citationView; a test compares MCP and SSE citations for one turn
- [ ] #2 An MCP tool returns freshness for the agent own answers and refuses others
- [ ] #3 Spec phase: User Story 1 - An agent and the UI see the same citations (Priority: P1)
- [ ] #4 Spec phase: User Story 2 - An agent can check whether its answer is still fresh (Priority: P1)
- [ ] #5 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 2. Worktree nested under the session worktree.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Implementer (T001-T006, ~101k tokens, 22 assistant turns on claude-sonnet-5-5): commit 59450b1. core/qa.ts unchanged — citationView already exported via core index. Red run: both freshness tests failed red before implementation; the parity test passed first run (characterization, old builder produced same fields). Deviation: module-level bumpVersion so snippets exceed 300 chars (mid-test bump hit query fetch cache).
<!-- SECTION:NOTES:END -->
