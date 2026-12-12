# Tasks: Provision a VM through IaC (spec 076, TASK-63)

**Input**: spec set in this directory. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read the spec set first; do not change it; record deviations in
  `deviations.md` (D1 onward).
- Commit per task as `TASK-63 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, reset, or run backlog commands.
- Never contact a real hypervisor, forge, IaC backend or repository, and never run a real
  `terraform`/`tofu`; tests use fake tool scripts in temp dirs and the fakes. Placeholders only; no
  `vm-1NN` strings; build password-like test values at run time (gitleaks). Full check
  (`--continue`, only store-postgres may fail) after the last edit, with biome on apps/packages/e2e
  and on docs (root config); revert the token-check report.

## Phase 1: Contracts, ports, rendering

- [x] T001 contracts provisioning.ts; plans.ts `iac` target and `iac.apply`; error codes; tests
- [x] T002 IaC runner port optional methods and hypervisor port additions, capability flags, contract suites; ADR-0064 (supersedes ADR-0061's read-only decision; ADR-0061 status updated)
- [x] T003 Rendering and escaping (R4), cloud-init preview, profile validation; tests

## Phase 2: Adapters

- [x] T004 iac-fake: speculative plan, plan, apply (adds a VM to a shared fake hypervisor when wired), revision
- [x] T005 iac-terraform: speculative plan in a temp copy (R2), saved plan and apply (R3), JSON progress (R1), revision; tests with fake tool scripts
- [x] T006 Hypervisor fake and Proxmox adapter: templates (lineage R5), storages, bridges; tests on recorded responses

## Phase 3: Core

- [x] T007 Provisioning service and records `vm-proposal`, `iac-apply`; name checks
- [x] T008 Operations `vm_preview`, `vm_propose` (confirm card, draft PR), `list_vm_proposals`; golden tool lists
- [x] T009 Gate family `iac` (`iac.apply`: preview, fingerprint, risky, revision check, operator-only apply, progress, Timeline events)
- [x] T010 Inbox kind `vm.proposal` (absorbed by its apply plan); job kind `vm-proposals.read`; redaction test

## Phase 4: Server and API

- [ ] T011 Config `profiles[]` in the IaC file, demo profile for `IP_IAC=fake`; wiring; routes; demo compose; tests

## Phase 5: Web

- [ ] T012 New VM form and preview, confirm card, templates on node pages, proposal evidence, apply preview; tests

## Phase 6: E2E and docs

- [ ] T013 e2e/provisioning.spec.ts (quickstart 1 to 3)
- [ ] T014 docs/provisioning.md; docs/iac-runners.md (apply capability, keeping the checkout current); README; deploy.md
