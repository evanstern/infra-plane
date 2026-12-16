---
id: TASK-165
title: 'ADR and build: one approval for a run''s commands'
status: To Do
assignee: []
created_date: '2026-12-16T05:06:47Z'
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
