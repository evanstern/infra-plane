# Tasks: spec 109 (TASK-109)

**Tests:** written first and run red.

## Dispatch rules

- Work only in `/home/user/infra-plane/.worktrees/task-109`. Read spec.md, plan.md and ADR-0092
  first; do not change them; record deviations in `deviations.md` (D1 onward).
- Commit per task as `TASK-109 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never contact a real hypervisor. Placeholders only; no `vm-1NN` strings (build them at run time).
- A test with a fixed clock passes that clock to every store and fake it builds.
- Full check after the last edit (biome on apps/packages/e2e and on docs with the root config,
  turbo with `--continue`; only store-postgres#test may fail without Docker); revert the
  token-check report.

## Phase 1

- [x] T001 Ports and contract cases (D1)
- [x] T002 Proxmox jobs and fixture (D2); fake and backup-hypervisor (D3); SC1
- [x] T003 Backup service flag, contracts, coverage (D4, D5); SC2, SC3
- [x] T004 Web: schedule display and flag (D6); SC4
- [x] T005 Docs (D7); full check
