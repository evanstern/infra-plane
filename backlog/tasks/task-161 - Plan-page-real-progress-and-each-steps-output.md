---
id: TASK-161
title: 'Plan page: real progress and each step''s output'
status: Done
assignee: []
created_date: '2026-12-16T05:06:34Z'
updated_date: '2026-12-16T20:36:33Z'
labels:
  - declutter
dependencies:
  - TASK-160
ordinal: 149000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Replace the bar fixed at 30% with real progress: step n of m, the step's own figure when its source reports one, elapsed time otherwise. Show each step's output with the step, including a host command's standard output and error, last lines first and the rest on click (P4, P5). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 No progress bar is drawn without a number behind it
- [x] #2 A host.command plan shows its output on the plan page
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 148 (specs/148-plan-progress-output). Stacked on TASK-162. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= is from the implementer's report (subagent transcript not readable on this host).
Implementer's calls: the bar with no number was LogStream's pulsing tail bar, now removed everywhere. The only progress figure is a Proxmox-style percent line in the step's task log (percentOfLog); every other step shows elapsed time. Host command output is served by the operator-only GET /api/plans/:id/output and is never in the plan or the audit entries. Known gap: apps/server dist/dev.js does not wire hostCommand, so the dev server cannot run runbook host commands (follow-up card owed). Screenshots: /mnt/project-files/declutter-build/task-161/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The plan page shows 'Step n of m, the step, the elapsed time'. A bar appears only when the step's log reports a percentage. Each step's output sits with its step: the last 10 log lines, with the rest on click. A host.command plan shows its stdout, stderr and exit code from a new operator-only route (spec 148).
<!-- SECTION:FINAL_SUMMARY:END -->
