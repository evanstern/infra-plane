---
id: TASK-186
title: >-
  Entity tabs: the most used tabs, a More menu, and a dot where something needs
  attention
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:49:50Z'
updated_date: '2026-12-16T17:36:52Z'
labels:
  - declutter
dependencies: []
ordinal: 164000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
An entity page shows up to five tabs chosen per kind and puts the rest under a More menu (Q2). For a VM: Overview, Backups, Snapshots, Changes, Health; Resources, Logs and Docs under More. A tab that is not available stays hidden as today. A tab carries a dot only when something in it needs attention. Tab routes and deep links do not change. Decision: docs/decisions/task-158-declutter-estate-pages.md. Mock-up: docs/design/declutter/phase-4/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A VM shows five tabs and a More menu holding the rest
- [x] #2 A tab shows a dot only when something in it needs attention
- [x] #3 Existing tab routes still open their tab, including one under More
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 156 (specs/156-entity-tabs-more): tasks.md phases, dispatched to sonnet-implementer in .worktrees/task-186; orchestrator reviews screenshots against the mock-up, merges main in, pnpm check, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
Local gate: turbo check green except store-postgres testcontainers suites (no docker in the container; CI runs them). e2e shell, dependencies, logs, secrets, runbooks, coverage run locally against a hand-built demo: green.
Entity layouts for vm, stack, service, node and share pass no flags yet, so no dot shows there today; TASK-187 feeds the VM's flags and TASK-189 the stack's.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Entity pages show up to five tabs per kind (vm: Overview, Backups, Snapshots, Changes, Health), the rest under a More menu that names the current tab when it is under More; tab routes unchanged. Tabs show a dot only for a danger or action flag, never a pill. New EntityTabBar component; SPEC 7.2 and the VM help note amended; e2e walks open More first.
<!-- SECTION:FINAL_SUMMARY:END -->
