# Feature Specification: Deterministic host-ssh test keys

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-126 · **Spec:** 103
**Status:** Final (bug card; its acceptance criteria are the scope, W4-OC-1).

## Context

`packages/host-ssh/test/ssh-server.test.ts` generates four random ed25519 key pairs per run with
ssh2's `utils.generateKeyPairSync`. Now and then ssh2's `parseKey` rejects one with "Malformed
OpenSSH public key" and all 8 tests fail (seen on PR 65 CI; main passed).

## Design decisions

- **D1. Fixed keys.** The four keys (host, other host, client, stranger) are fixed fixtures, not
  generated at run time. Prefer building them from fixed 32-byte seeds in the test (so no private
  key block sits in the public repo for gitleaks to flag); if ssh2 cannot load a seed-built key,
  commit four OpenSSH-format test keys under `packages/host-ssh/test/fixtures/`, each with a
  comment that it is a test-only key, and add their gitleaks fingerprints to `.gitleaksignore`.
  The shared helper `packages/host-ssh/test/support/fixed-keys.ts` also covers the sftp support server, command adapter, file transport and drill-archive-ssh tests (the drill-archive-ssh package keeps its own copy of the helper).
- **D2. Same coverage.** Every existing test keeps its assertions; only the key source changes.
  Each fixture key must be checked once to parse with `utils.parseKey` (a guard test).
- **D3. Proof.** The suite passes 50 runs in a row locally (`vitest run` of that file in a loop);
  the count goes in the card's notes.

## Acceptance criteria

1. ssh-server.test.ts uses fixed fixture keys, no key generation at run time.
2. The suite passes 50 runs in a row locally.
