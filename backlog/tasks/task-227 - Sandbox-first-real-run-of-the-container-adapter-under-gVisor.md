---
id: TASK-227
title: 'Sandbox: first real run of the container adapter under gVisor'
status: To Do
assignee: []
created_date: '2026-12-17T23:36:25Z'
updated_date: '2026-12-17T23:37:41Z'
labels:
  - agent-gateway
  - sandbox
  - live-test
dependencies:
  - TASK-226
priority: medium
ordinal: 197000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The container sandbox adapter (TASK-208, spec 186) has only run against a scripted fake CLI. Install gVisor (runsc) on a container host, set up through the deployment repository's automation (Ansible) rather than by hand, register it with Docker or Podman, and run the adapter for real: start-up probe, a plan's sandbox-check, and clean-up. Fix what the real run shows. After the Proxmox LXC run (Evan 2026-12-17: Proxmox first).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Start-up passes the gVisor probe and Settings shows the runsc runtime
- [ ] #2 A plan's sandbox-check runs in a real container with no network and a read-only root, and the container is removed afterwards
- [ ] #3 Any adapter fix the real run needs lands with a regression test
- [ ] #4 runsc is installed and registered on the chosen host by the deployment repository's automation, not by hand
<!-- AC:END -->
