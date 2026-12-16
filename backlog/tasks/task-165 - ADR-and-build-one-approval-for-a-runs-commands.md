---
id: TASK-165
title: 'ADR and build: one approval for a run''s commands'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:06:47Z'
updated_date: '2026-12-16T22:16:14Z'
labels:
  - declutter
dependencies:
  - TASK-164
ordinal: 153000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Write the ADR for an approval that covers every command of one runbook run, each shown in full before approval: offered as a choice when the run starts, commands only, never a destructive step, and a failed command stops the run. Then build the choice on the run start (Q4). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An accepted ADR records what one approval covers and its limits
- [ ] #2 The run start offers 'Ask me at each command' and 'Show me both commands now and approve once'
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0131 (Accepted at sweep sign-off 2026-12-16) lands here; spec specs/154-run-approval. Built on task-164-wip (TASK-164, ADR-0132) ahead of its merge. sonnet-implementer in .worktrees/task-165.
<!-- SECTION:PLAN:END -->
