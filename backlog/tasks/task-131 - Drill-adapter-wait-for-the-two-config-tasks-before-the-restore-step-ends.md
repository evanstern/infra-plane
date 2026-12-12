---
id: TASK-131
title: 'Drill adapter: wait for the two config tasks before the restore step ends'
status: Done
assignee: []
created_date: '2026-12-12T06:17:00Z'
updated_date: '2026-12-12T20:02:56Z'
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
- [x] #1 prepare() waits for both config tasks, and a failed config task fails the restore step
- [x] #2 A test with a stand-in that finishes the config tasks late shows the start step still passes
- [x] #3 The network change is confirmed complete before the tag is written
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Already done by TASK-112 (commit c8610dc6, PR on main): setConfig in packages/drill-proxmox/src/adapter.ts waits for each config task with waitTask, prepare() awaits the network change before it writes the tag, and a failed config task fails the step and destroys the VM. Tests in packages/drill-proxmox/test/adapter.test.ts: 'waits for the config tasks, so the memory is applied before any start' (the fake applies a config change only when its task ends, after configPolls polls, and start passes) and 'removes the VM when a config task fails'. Checked 2026-12-12 for the wave-4 runbook (lane C).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
No code change: TASK-112 (c8610dc6) already made prepare() wait for both config tasks in order, with tests for late and failed config tasks.
<!-- SECTION:FINAL_SUMMARY:END -->
