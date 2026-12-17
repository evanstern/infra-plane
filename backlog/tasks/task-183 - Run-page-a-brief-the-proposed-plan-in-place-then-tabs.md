---
id: TASK-183
title: 'Run page: a brief, the proposed plan in place, then tabs'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:44:45Z'
updated_date: '2026-12-17T00:23:16Z'
labels:
  - declutter
dependencies:
  - TASK-177
ordinal: 161000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The agent run page is titled with what was asked. Under it: the state, one sentence on where the run stands (a finished run's result, marked as the agent's words) and three facts. When the run waits on a plan, the plan block is on the page with its buttons, so a plan that is not destructive is approved there (Q1); a destructive plan is approved only on its own page. Then tabs: What it did, What it thinks (investigations), About this run. A tool call is one line in words, its result; the tool id and the formatted request and answer open in place. Decision: docs/decisions/task-158-declutter-automation.md. Mock-up: docs/design/declutter/phase-3/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The run page shows the brief and the tabs as the mock-up has them
- [ ] #2 A waiting run shows its plan's block; a non-destructive plan can be approved there
- [ ] #3 A tool call row leads with its result and opens to its tool id, request and answer, JSON formatted
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/155-run-page-brief. Built on lane A's TASK-177 branch (PR 168) ahead of its merge. sonnet-implementer in .worktrees/task-183.
<!-- SECTION:PLAN:END -->
