---
id: TASK-131
title: 'Drill adapter: wait for the two config tasks before the restore step ends'
status: To Do
assignee: []
created_date: '2026-12-12T06:17:00Z'
labels:
  - proxmox
  - bug
dependencies: []
priority: medium
ordinal: 124000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 while preparing live test 9, by reading packages/drill-proxmox/src/adapter.ts against the hypervisor. In prepare(), the adapter sends two config changes with POST: the link_down change of every network device, then the drill tag and description. The hypervisor runs each one as a task and answers with a task id. The adapter discards both ids and returns. The start step then reads the config and refuses when the tag or a link_down flag is missing. On the first real drill both tasks ended in the same second as the restore, so the drill passed. On a slower or busier node the start step can read the config first. The result is a safe refusal (the VM is not started and tear-down removes it), but the drill fails for no real reason, and the hypervisor removes the rights set on the drill VM when it is destroyed. The restore and the start calls already wait for their tasks with waitTask.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 prepare() waits for both config tasks, and a failed config task fails the restore step
- [ ] #2 A test with a stand-in that finishes the config tasks late shows the start step still passes
- [ ] #3 The network change is confirmed complete before the tag is written
<!-- AC:END -->
