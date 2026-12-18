---
id: TASK-226
title: 'Sandbox: first real run of the Proxmox LXC adapter'
status: To Do
assignee: []
created_date: '2026-12-17T23:36:08Z'
labels:
  - agent-gateway
  - sandbox
  - live-test
dependencies: []
priority: high
ordinal: 196000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Proxmox LXC sandbox adapter (TASK-207, spec 181) has only run against API and node-shell fakes. Run it for real on the Proxmox host in a live session with Evan: prepare an unprivileged template CT with the check tools, pick a vmid range outside the drill range, set IP_SANDBOX=proxmox-lxc with its keys, and run a config check on a plan. Every write to the Proxmox host (template creation, clones) needs Evan's approval at the time. Fix whatever the real host shows the fakes missed. Evan 2026-12-17: do the sandbox adapters, Proxmox first.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A template CT and vmid range are set up per docs/sandbox/proxmox-lxc.md, with Evan's approval for each host write
- [ ] #2 A plan's sandbox-check runs in a real cloned CT and shows passed or failed with an excerpt
- [ ] #3 The clone is destroyed after the check, and the reaper closes a deliberately leftover one
- [ ] #4 Any adapter fix the real run needs lands with a regression test
<!-- AC:END -->
