---
id: TASK-126
title: Fix flaky host-ssh SSH server test keys
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T05:23:32Z'
updated_date: '2026-12-12T21:41:29Z'
labels:
  - test
  - flake
dependencies: []
priority: low
ordinal: 121000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
packages/host-ssh test/ssh-server.test.ts generates random ed25519 keys per run (utils.generateKeyPairSync); ssh2 parseKey sometimes rejects one with 'Malformed OpenSSH public key' (seen on PR 65 CI, all 8 tests failed; main passed). Use fixed fixture keys so the suite is deterministic.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 ssh-server.test.ts uses fixed fixture keys, no key generation at run time
- [ ] #2 The suite passes 50 runs in a row locally
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/103-ssh-test-keys: fixed seed-built (or committed test-only, gitleaks-ignored) keys; parse guard; 50 runs in a row.
<!-- SECTION:PLAN:END -->
