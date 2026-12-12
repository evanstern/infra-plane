# Tasks: spec 110 (TASK-110)

**Tests:** written first and run red.

## Dispatch rules

- Work only in `/home/user/infra-plane/.worktrees/task-110`. Read spec.md, plan.md and ADR-0093
  first; do not change them; record deviations in `deviations.md` (D1 onward) and the wearout
  finding in `research.md`.
- Commit per task as `TASK-110 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never contact a real hypervisor or host. Placeholders only (example.internal); no `vm-1NN`
  strings (build them at run time); build password-like values at run time (gitleaks).
- A test with a fixed clock passes that clock to every store and fake it builds.
- Full check after the last edit (biome on apps/packages/e2e and on docs with the root config,
  turbo with `--continue`; only store-postgres#test may fail without Docker); revert the
  token-check report.

## Phase 1: Port and adapters

- [x] T001 Port and contract suite (D1)
- [ ] T002 Proxmox adapter, fixture routes, research.md wearout finding (D2); SC1
- [ ] T003 Fake (D3)

## Phase 2: Core and app

- [ ] T004 Housekeeping service and check source (D4); SC2
- [ ] T005 Gate family and plan action (D5); SC3
- [ ] T006 Config, wiring, HTTP, operation, goldens, demo (D6)
- [ ] T007 Node Overview panel; e2e (D7); SC4

## Phase 3

- [ ] T008 Docs (D8); full check
