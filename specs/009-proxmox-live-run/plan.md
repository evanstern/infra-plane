# Implementation Plan: Run the Proxmox adapter's live suite against a real host

**Branch**: `task-15-proxmox-live-suite` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

This is a verification task. The orchestrator runs the existing live suite
(`pnpm --filter @infra-plane/hypervisor-proxmox test:live`) against the real host, in two
steps: read test first, then the write test after the operator approves. Code changes happen
only if the run exposes an adapter defect; each fix is dispatched to the implementer with a
fixture-based regression test. Results go on the card, never into tracked files.

## Technical Context

**Language/Version**: TypeScript 5, Node 22. **Testing**: vitest (`--project hypervisor-proxmox`).
**Target**: the operator's Proxmox VE host, reached from the workstation.
**Constraints**: no site values in tracked files; the secret never touches disk in the repo or chat.

## Constitution Check

- **I. No site data.** Pass. Results live on the card; host values stay in the operator's shell.
- **II. Ports and adapters.** Pass. Any fix stays inside `packages/hypervisor-proxmox`.
- **III. Gate every write at the tool.** Pass. The live suite calls the adapter directly, by
  design, as test code. Production writes still go through the gate.
- **IV, V.** Not affected.

## Design

### Running the suite

The operator supplies the four `IP_TEST_PVE_*` values. The secret is read from Vaultwarden into
the environment of the one test command (for example with the operator's `bw` session), never
echoed. Read test only: `vitest run --project hypervisor-proxmox live -t "reads inventory"`. Write
test: `-t "reboots, snapshots"`, after OC-4.

### Fix loop

A failure is triaged as one of three causes:

- **Environment** (TLS, privilege, network): the operator fixes it.
- **Adapter defect**: capture the real response shape. Redact host values. Add it as a fixture
  under `packages/hypervisor-proxmox/test/fixtures/`. Write a failing client or contract test,
  then fix it. Dispatch this to the implementer.
- **Suite defect**: fix the test.

Re-run the live suite after any fix.

### Recording

Card notes: the date, the commit, each test's result, the TLS choice, the leftover snapshot's
name (for the operator to delete), and each finding with its fix commit or card.

## Project Structure

```text
packages/hypervisor-proxmox/src/          # only if a defect is found
packages/hypervisor-proxmox/test/         # regression fixtures and tests, only if needed
docs/deploy.md                            # only if the run proves a correction
```
