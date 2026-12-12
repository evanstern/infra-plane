# Implementation Plan: Deploy a stack

**Branch**: `claude/project-thread-ke5s57` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

A `deploy-runner` port with `fake`, `ansible`, `compose` and `script` adapters chosen in config; a
`stack` gate family (deploy, rollback) storing previews and blast radius on the plan and streaming
runner events through the task log; `deploy` records with Timeline events; the desired-state port
gains revisions and old files; web Deploy action, plan previews, deploy history with rollback, and
the `deploy.failed` Inbox kind; docs per runner. Decisions: [research.md](research.md).

## Technical Context

TypeScript on Node; child processes by argument vector (`node:child_process` spawn). One new stored
record type (`deploy`). Tests: vitest, a deploy-runner contract suite, fake executables in fixtures
for ansible, compose and script; redaction test; e2e on the fake runner in CI.

## Constitution Check

- [x] I. No site data: playbook paths, hosts and keys are config; examples use placeholders.
- [x] II. Ports and adapters: new port, four adapters, contract suite; desired-state port extended.
- [x] III. Gate writes: every deploy goes plan → approve → apply; built against fakes (W2-OC-3).
- [x] IV. Cite or abstain: previews and events are shown as produced; failures named.
- [x] V. Vertical slice.

## Project Structure

```text
packages/contracts/src/deploys.ts, plans.ts (stack target and actions)
packages/core/src/ports/deploy-runner.ts, desired-state.ts (revision, files)
packages/core/src/app/gate-stack.ts, deploys.ts, operations/deploys.ts, inbox/kinds/deploy-failed.ts
packages/core/test/contract/deploy-runner.contract.ts
packages/deploy-fake/  packages/deploy-exec/ (ansible, compose, script over one exec core)
packages/desired-iac-dir (git revisions)
apps/server/src/deploy-wiring.ts, config.ts   apps/api/src/api/deploys.ts
apps/web: stack Deploy action, plan previews, Changes tab history, inbox evidence
e2e/deploy.spec.ts  docs/deploy-runners.md
```

## Phases

1. Contracts, port, contract suite, desired-state revision/files. 2. Adapters (fake, exec runners,
iac-dir git revisions). 3. Core gate family, deploy records, Timeline, operations, Inbox kind,
redaction. 4. Server and API. 5. Web. 6. E2E and docs.
