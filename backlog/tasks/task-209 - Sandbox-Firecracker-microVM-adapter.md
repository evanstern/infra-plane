---
id: TASK-209
title: 'Sandbox: Firecracker microVM adapter'
status: Done
assignee: []
created_date: '2026-12-16T23:29:59Z'
updated_date: '2026-12-17T22:34:35Z'
labels:
  - agent-gateway
  - stage-2
  - sandbox
dependencies:
  - TASK-207
priority: low
ordinal: 187000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A Firecracker adapter for the sandbox port on a bare-metal host, the closest match to a microVM per session.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The Firecracker adapter passes the sandbox contract tests
- [x] #2 Its doc page explains host requirements and setup
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 187 (specs/187-sandbox-firecracker). Cut from task-208 (shared SandboxHostRunner + local runner). Dispatch sonnet-implementer. Gate, PR after 208, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Merged 208's squash (ours trick) and main. Gate: 452/452 turbo tasks before the 208 test-fix sync (store-postgres left to CI). Untested against real Firecracker/jailer (deviations 1: CONNECT and request in one socat call; jailer with a pre-filled chroot; pid file path); the first real dry open is a live check.

CI fix: the file-cap test pushed ~1 MiB payloads through the shell guest agent (8-9.5 s on CI); MiB transfers now held by the fake host, real agent still covers small files; over-cap put asserted to send nothing.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adds the Firecracker sandbox adapter (spec 187): IP_SANDBOX=firecracker runs each sandbox as a microVM on a KVM host (local or over host-access SSH), optionally under jailer, with no network, a copied read-only base rootfs and a size-capped scratch disk at /work. A shipped POSIX sh guest agent (vsock port 5000, line protocol with base64 values) runs exec/put/get; guest/build-rootfs.sh builds the base image. Start-up checks /dev/kvm, the binaries, socat and the image paths, naming docs/sandbox/firecracker.md.
<!-- SECTION:FINAL_SUMMARY:END -->
