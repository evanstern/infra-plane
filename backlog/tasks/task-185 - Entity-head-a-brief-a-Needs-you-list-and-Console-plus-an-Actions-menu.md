---
id: TASK-185
title: 'Entity head: a brief, a Needs you list, and Console plus an Actions menu'
status: Done
assignee: []
created_date: '2026-12-16T05:49:46Z'
updated_date: '2026-12-16T17:38:15Z'
labels:
  - declutter
dependencies: []
ordinal: 163000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The shared entity frame's head becomes a brief: the name and state, one sentence built from the entity's data, and three key facts (for a VM: CPU, memory and disk, each with a small bar). Details such as the VMID, uptime and lock are one click away; a lock shows in the head only when there is one. The VM's six buttons become Console and an Actions menu holding Shut down or Start, Reboot, Back up now, Check this VM and Explain this VM (Q1); every action is still a plan at the gate. A Needs you list shows the entity's open Inbox items, and is absent when there are none. Decision: docs/decisions/task-158-declutter-estate-pages.md. Mock-up: docs/design/declutter/phase-4/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The VM head shows the brief and two controls, as the mock-up has them
- [x] #2 The Needs you list shows the entity's open Inbox items and is absent when there are none
- [x] #3 Every action of the old buttons is reachable from the Actions menu
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 142 (specs/142-entity-head). Shared frame head as a brief; Needs you; Console + Actions. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= is from the implementer's report (subagent transcript not readable on this host).
Calls made by the implementer: a high bar (90% or more) is drawn heavier, not amber, because amber is reserved for destructive (token check). The Check this VM card left the VM Overview, since it is now in the menu (overlaps TASK-187). The stack keeps Deploy as its button (TASK-189 reworks it). New: GET /api/inbox?entity=<kind>:<id>. Screenshots: /mnt/project-files/declutter-build/task-185/.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
(e2e engines head assertion follows the brief; served= from the implementer's report)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The shared entity frame's head is a brief (sentence and up to three facts, VM facts with bars), with identifiers behind Details, a lock pill only when locked, a Needs you list of the entity's open Inbox items, and Console plus an Actions menu on the VM holding every old action (spec 142).
<!-- SECTION:FINAL_SUMMARY:END -->
