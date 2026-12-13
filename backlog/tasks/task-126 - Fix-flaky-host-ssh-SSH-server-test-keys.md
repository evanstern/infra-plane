---
id: TASK-126
title: Fix flaky host-ssh SSH server test keys
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T05:23:32Z'
updated_date: '2026-12-12T21:47:55Z'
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
- [x] #1 ssh-server.test.ts uses fixed fixture keys, no key generation at run time
- [x] #2 The suite passes 50 runs in a row locally
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/103-ssh-test-keys: fixed seed-built (or committed test-only, gitleaks-ignored) keys; parse guard; 50 runs in a row.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=haiku pinned=haiku served=claude-haiku-5-5

50 consecutive runs of test/ssh-server.test.ts: 50 pass, 0 fail (keys built from fixed seeds into OpenSSH format; no key material in source).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ssh-server.test.ts builds its four ed25519 keys from fixed seeds into OpenSSH format at load; no run-time generation, no key material in the repo. Guard test parses each key. 50/50 runs pass.
<!-- SECTION:FINAL_SUMMARY:END -->
