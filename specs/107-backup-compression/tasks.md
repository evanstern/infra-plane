# Tasks: spec 107 (TASK-127)

**Tests:** written first and run red.

## Dispatch rules

- Work only in the worktree you are given. Read spec.md and plan.md first; do not change them;
  record deviations in `deviations.md` (D1 onward).
- Commit per task as `TASK-127 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never contact a real hypervisor. Placeholders only; no `vm-1NN` strings (build at run time).
- A test with a fixed clock passes that clock to every store and fake it builds.
- Full check after the last edit (biome on apps/packages/e2e and on docs with the root config,
  turbo with `--continue`; only store-postgres#test may fail without Docker); revert the
  token-check report.

## Phase 1

- [x] T001 Contracts and port: compression modes; fake and Proxmox adapter (D1, D2); SC1
- [x] T002 Gate, config and wiring: default, param, fingerprint, start-up check (D3, D5); SC2, SC4
- [x] T003 Expected result text, tool schema/plan form, goldens (D4, D6); SC3
- [ ] T004 Docs (D7); full check
