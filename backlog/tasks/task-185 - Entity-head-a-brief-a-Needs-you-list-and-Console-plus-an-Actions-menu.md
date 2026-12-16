---
id: TASK-185
title: 'Entity head: a brief, a Needs you list, and Console plus an Actions menu'
status: In Progress
assignee: []
created_date: '2026-12-16T05:49:46Z'
updated_date: '2026-12-16T15:44:18Z'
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
- [ ] #1 The VM head shows the brief and two controls, as the mock-up has them
- [ ] #2 The Needs you list shows the entity's open Inbox items and is absent when there are none
- [ ] #3 Every action of the old buttons is reachable from the Actions menu
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 142 (specs/142-entity-head). Shared frame head as a brief; Needs you; Console + Actions. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
