# Tasks: spec 111 (TASK-133)

**Tests:** written first and run red.

## Dispatch rules

- Work only in `/home/user/infra-plane/.worktrees/task-133`. Read spec.md, plan.md and ADR-0094
  first; do not change them; record deviations in `deviations.md` (D1 onward).
- Commit per task as `TASK-133 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never contact a real host or CA. Placeholders only (example.internal); no `vm-1NN` strings;
  build password-like and key-like values at run time (gitleaks).
- A test with a fixed clock passes that clock to every store and fake it builds.
- Full check after the last edit (biome on apps/packages/e2e and on docs with the root config,
  turbo with `--continue`; only store-postgres#test may fail without Docker); revert the
  token-check report.

## Phase 1

- [x] T001 Port and contract suite; fake (D1)
- [x] T002 Command adapter over host access (D2); SC1
- [x] T003 Gate family `cert`, expiry re-check (D3); SC2
- [x] T004 Inbox and web Renew (D4)
- [x] T005 Config, wiring, operation, demo, goldens (D5); e2e SC3
- [x] T006 Docs (D6); full check
