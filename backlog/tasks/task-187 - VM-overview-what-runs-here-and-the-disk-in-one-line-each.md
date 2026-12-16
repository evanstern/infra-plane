---
id: TASK-187
title: 'VM overview: what runs here and the disk in one line each'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:49:53Z'
updated_date: '2026-12-16T21:56:13Z'
labels:
  - declutter
dependencies:
  - TASK-185
ordinal: 165000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The VM Overview lists what runs on the VM, one line per stack with its state, its running count and its top flag, and shows the disk as one line that opens to its chart. The State card and the Check this VM card are removed: their content is in the head's brief and the Actions menu. Decision: docs/decisions/task-158-declutter-estate-pages.md. Mock-up: docs/design/declutter/phase-4/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The Overview shows the stacks as one-line rows and the disk as one line that opens to the chart
- [x] #2 The State card and the Check this VM card are gone, with nothing lost
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 160 (specs/160-vm-overview-one-line); branch cut from task-186-wip (TASK-185 on main). Also feeds the VM's tab dots left unfed by TASK-186. Dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
Local gate green except store-postgres testcontainers suites (no docker here; CI runs them). The State card held Node, State, Lock, CPU, Memory, Disk, Uptime; all are in the TASK-185 head (pills, facts, Details), so nothing moved. Stack rows show the runtime host's flags (unhealthy, stopped, unknown); pending plans and updates are not in that data, so they are not shown on the row.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5 (e2e run: full suite locally on the task-189 branch; two walks follow the Health tab dot)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The VM Overview lists what runs on the VM, one line per stack (state mark, name, running count in words, top flag) linking to the stack, and shows the disk as one line (used of size, growth over 30 days) that opens to the chart. The State card is gone (its facts are in the head). The VM layout now feeds the tab dots: Health when a check is down or flapping, Backups for an action-hue backup flag.
<!-- SECTION:FINAL_SUMMARY:END -->
