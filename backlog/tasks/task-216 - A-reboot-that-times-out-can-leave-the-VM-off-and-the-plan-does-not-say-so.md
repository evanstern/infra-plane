---
id: TASK-216
title: A reboot that times out can leave the VM off, and the plan does not say so
status: To Do
assignee: []
created_date: '2026-12-17T06:24:00Z'
labels: []
dependencies: []
priority: high
ordinal: 194000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Live finding 2026-12-17. A reboot plan failed with 'VM quit/powerdown failed - got timeout' after the hypervisor's default 60 seconds. The guest finished its shutdown 38 seconds later and the VM stayed off. The plan page showed only the failure, so the operator did not know what to do next. The brief called the wait 'The default wait for the guest' and offered no longer one.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The reboot and shutdown briefs name the wait in seconds, and the operator can choose a longer one before approval
- [ ] #2 After a reboot times out, the plan page keeps reading the VM's state and says in words whether it is still running, shutting down or off
- [ ] #3 When the VM is off after a failed reboot, the plan page offers a Start plan as the next step
<!-- AC:END -->
