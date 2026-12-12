# Implementation Plan: Scheduled drift detection, with opt-in reconcile

**Spec**: `spec.md` · **Task**: TASK-60 · **ADR**: 0061 (iac-runner port) if the port shape needs one; lane C owns 0060-0069.

## Summary

A `drift.check` scheduler job kind gathers stack drift (spec 056 service), config drift (spec 058
runner `check-diff` at the last deployed revision) and IaC drift (new `iac-runner` port, refresh-only
plan), stores one `drift-check` record, raises Inbox items, and for opted-in stacks proposes one
`stack.deploy` plan to the declared revision. Read only except the proposed plan, which goes
through the gate.

## Technical Context

TypeScript on Node; the terraform adapter spawns by argument vector through the spec 058 exec core
(`packages/deploy-exec`, deadline, env allowlist, redaction) or a shared copy of it. New records:
`drift-check`, `reconcile-setting`. Tests: vitest, an iac-runner contract suite, fake executables
for `terraform`/`tofu` emitting JSON lines; redaction test; e2e on fakes.

## Constitution Check

- [x] I. No site data: workspace roots, binaries, env names are config; placeholders in examples.
- [x] II. Ports and adapters: new port, two adapters, contract suite; reuses deploy-runner and
  desired-state ports.
- [x] III. Gate writes: reconcile only creates plans; apply stays operator-only (ADR-0009, D9 of
  spec 058). No IaC apply.
- [x] IV. Cite or abstain: findings carry their source and time; failures named with an error word.
- [x] V. Vertical slice.

## Project Structure

```text
packages/contracts/src/drift-checks.ts (records, views, IaC findings), drift.ts (evidence kinds)
packages/core/src/ports/iac-runner.ts; test/contract/iac-runner.contract.ts
packages/core/src/app/drift-checks/ (job, service, reconcile, records)
packages/core/src/app/inbox/kinds/iac-drifted.ts; drift-detected (evidence kinds)
packages/core/src/app/operations/drift.ts (get_drift extended, list_drift_checks)
packages/iac-fake/  packages/iac-terraform/
apps/server/src/iac-wiring.ts, config.ts (IP_IAC_FILE, IP_IAC)   apps/api/src/api/drift-checks.ts
apps/web: Drift report Last checked + Infrastructure; stack Changes config diff; stack reconcile switch; iac.drifted evidence body
e2e/drift-checks.spec.ts  docs/iac-runners.md  docs/drift-checks.md
```

## Phases

1. Contracts, iac-runner port and contract suite. 2. Adapters (fake, terraform). 3. Core: job,
records, reconcile, Inbox, operations, redaction. 4. Server, config, API, demo. 5. Web. 6. E2E, docs.
