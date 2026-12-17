---
id: TASK-228
title: 'Sandbox: first real run of the Firecracker adapter'
status: To Do
assignee: []
created_date: '2026-12-17T23:36:30Z'
labels:
  - agent-gateway
  - sandbox
  - live-test
dependencies:
  - TASK-227
priority: medium
ordinal: 198000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Firecracker sandbox adapter (TASK-209, spec 187) has only run against a fake host. Three behaviours are unproven until a real host: the vsock CONNECT line and request sent in one socat call, jailer with a pre-filled chroot, and the jailer pid file path (spec 187 deviations, item 1). Pick a KVM host (the Proxmox node itself needs Evan's approval for every write; a nested-virt VM is the alternative), build the kernel and rootfs with guest/build-rootfs.sh, and run the adapter for real. Fix what the real run shows.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The host choice is agreed with Evan, and every write to the Proxmox host is approved at the time
- [ ] #2 Start-up passes, a plan's sandbox-check runs in a real microVM, and the VM and its directory are gone afterwards
- [ ] #3 The three unproven behaviours are confirmed or fixed, with regression tests
<!-- AC:END -->
