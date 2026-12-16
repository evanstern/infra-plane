---
id: TASK-163
title: 'Runbook page: tabs, one main button, reads run on their own'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:06:41Z'
updated_date: '2026-12-16T18:55:44Z'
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
- [x] #1 The runbook page matches the round 2 mock-up
- [x] #2 Starting a run while one is open asks to continue the open run first
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/152-runbook-page-tabs (spec, plan, tasks). Lane B of the declutter build sweep. Built by sonnet-implementer in .worktrees/task-163, one PR.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(Second dispatch merged TASK-181 in and moved the page to the shared SectionTabs. served= is from each implementer's own report; the subagent transcript is not readable on this host.)
Reads run on their own via the existing toNextWrite step option, called by the page after a start and after each successful step; no server or contract change. In-step buttons read Review this step / Run this step / Retry this step. The approve-once choice is TASK-165; the command plan in the step is TASK-164.
Local gates after merging main: turbo check 387 of 388 green; store-postgres#test needs Postgres (CI runs it). e2e runbooks.spec passed locally on a dev harness. Screenshots: /mnt/project-files/declutter-build/task-163/ (orchestrator compared with the round 2 mock-up).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The runbook page is a brief (title, run state, a line of step counts), one main button or a band (Start the run; Step K of N is waiting for you; Run finished), then tabs: Steps, About this runbook, Earlier runs. Steps are one line each and open in place, with output inside. Steps that only read run on their own up to the next command, replacing Run to next write. Starting while a run is open asks to continue it first. Spec 152.
<!-- SECTION:FINAL_SUMMARY:END -->
