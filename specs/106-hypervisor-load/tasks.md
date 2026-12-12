# Tasks: spec 106 (TASK-107)

**Tests:** written first and run red.

## Dispatch rules

- Work only in `/home/user/infra-plane/.worktrees/task-107`. Read spec.md, plan.md and ADR-0090
  first; do not change them; record deviations in `deviations.md` (D1 onward).
- Commit per task as `TASK-107 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never contact a real hypervisor or host. Placeholders only (example.internal); no `vm-1NN`
  strings (build them at run time); build password-like test values at run time (gitleaks).
- A test with a fixed clock passes that clock to every store and fake it builds.
- Full check after the last edit (biome on apps/packages/e2e and on docs with the root config,
  turbo with `--continue`; only store-postgres#test may fail without Docker); revert the
  token-check report.

## Phase 1: Port and adapters

- [x] T001 Port: `load` and `nodeMetrics` capabilities, types, contract suite (D1)
- [x] T002 Proxmox adapter + fixture routes (D2); fake hypervisor (D3)
- [ ] T003 `packages/metrics-hypervisor` and `HostSample.entity` placement (D4, D5)

## Phase 2: App

- [ ] T004 Config kind `hypervisor`, health wiring, start-up check, demo source (D6, R7)
- [ ] T005 Node resources service, operations, HTTP, tool sets and MCP goldens (D7)
- [ ] T006 Node Resources tab and route (D8); e2e for SC3

## Phase 3: Docs and gates

- [ ] T007 docs (R8); full check
