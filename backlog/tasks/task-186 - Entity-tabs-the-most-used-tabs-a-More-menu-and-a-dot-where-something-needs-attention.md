---
id: TASK-186
title: >-
  Entity tabs: the most used tabs, a More menu, and a dot where something needs
  attention
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:49:50Z'
updated_date: '2026-12-16T16:54:46Z'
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
- [ ] #1 A VM shows five tabs and a More menu holding the rest
- [ ] #2 A tab shows a dot only when something in it needs attention
- [ ] #3 Existing tab routes still open their tab, including one under More
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 156 (specs/156-entity-tabs-more): tasks.md phases, dispatched to sonnet-implementer in .worktrees/task-186; orchestrator reviews screenshots against the mock-up, merges main in, pnpm check, PR, merge on green.
<!-- SECTION:PLAN:END -->
