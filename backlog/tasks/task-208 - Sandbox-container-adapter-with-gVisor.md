---
id: TASK-208
title: 'Sandbox: container adapter with gVisor'
status: Done
assignee: []
created_date: '2026-12-16T23:29:55Z'
updated_date: '2026-12-17T22:00:13Z'
labels:
  - agent-gateway
  - stage-2
  - sandbox
dependencies:
  - TASK-207
priority: low
ordinal: 186000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A Podman or Docker adapter for the sandbox port, running with gVisor for stronger isolation.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The container adapter passes the sandbox contract tests
- [x] #2 Its doc page explains setup and how to verify gVisor is in use
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 186 (specs/186-sandbox-container-gvisor). Dispatch sonnet-implementer. 209 is cut from this branch (shared runner). Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Main (210, 211, 213) merged in cleanly. Gate: 448/448 turbo tasks (store-postgres left to CI). Deviations in specs/186-sandbox-container-gvisor/deviations.md. Not run against a real container runtime; first real verify is a live check.

CI fix: apps/web mcp-servers delegation test typed ~100 chars per keystroke and passed 5 s on a loaded runner; long values now pasted (48f9e0c4). Separate pre-existing leak noted: inbox.test.tsx emits ECONNREFUSED localhost:3000.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adds the container sandbox adapter (spec 186): IP_SANDBOX=container runs each sandbox as a locked-down Podman or Docker container under gVisor (runsc), on the app's host or a host-access entity over SSH. No network, read-only root, all caps dropped, unprivileged user, size-capped /work tmpfs, allowed images only (sandbox.image_not_allowed). runc is refused unless IP_SANDBOX_CONTAINER_ALLOW_UNSANDBOXED=on. Start-up checks the runtime and, by default, opens a probe that must show the gVisor banner in dmesg. SandboxHostRunner moved to core, with a new local argv-only runner.
<!-- SECTION:FINAL_SUMMARY:END -->
