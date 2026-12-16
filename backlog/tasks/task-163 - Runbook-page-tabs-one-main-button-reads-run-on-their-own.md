---
id: TASK-163
title: 'Runbook page: tabs, one main button, reads run on their own'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:06:41Z'
updated_date: '2026-12-16T16:55:24Z'
labels:
  - declutter
dependencies: []
ordinal: 151000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Rebuild the runbook page to the round 2 mock-up: tabs (Steps, About this runbook, Earlier runs); one main button; steps that only read run on their own up to the next command, replacing Run to next write; an open run says which step waits for the operator and the page offers to continue it instead of starting a second run (P7). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The runbook page matches the round 2 mock-up
- [ ] #2 Starting a run while one is open asks to continue the open run first
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/152-runbook-page-tabs (spec, plan, tasks). Lane B of the declutter build sweep. Built by sonnet-implementer in .worktrees/task-163, one PR.
<!-- SECTION:PLAN:END -->
