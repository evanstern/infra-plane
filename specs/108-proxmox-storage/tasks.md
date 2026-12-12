# Tasks: spec 108 (TASK-108)

**Tests:** written first and run red.

## Dispatch rules

- Work only in `/home/user/infra-plane/.worktrees/task-108`. Read spec.md, plan.md and ADR-0091
  first; do not change them; record deviations in `deviations.md` (D1 onward).
- Commit per task as `TASK-108 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never contact a real hypervisor. Placeholders only (example.internal); no `vm-1NN` strings
  (build them at run time); build password-like test values at run time (gitleaks).
- A test with a fixed clock passes that clock to every store and fake it builds.
- Full check after the last edit (biome on apps/packages/e2e and on docs with the root config,
  turbo with `--continue`; only store-postgres#test may fail without Docker); revert the
  token-check report.

## Phase 1

- [x] T001 Port `history` capability and contract case; fake (D1, D3)
- [ ] T002 Proxmox storage adapter and fixture routes (D2); SC1, SC4
- [ ] T003 Forecast backfill in the storage service (D4); SC2
- [ ] T004 Config kind `proxmox`, wiring, start-up check (D5); SC3
- [ ] T005 Docs (D7); full check
