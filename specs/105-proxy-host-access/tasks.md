# Tasks: spec 105 (TASK-132)

**Tests:** written first and run red.

## Dispatch rules

- Work only in `/home/user/infra-plane/.worktrees/task-132`. Read spec.md and plan.md first; do not
  change them; record deviations in `deviations.md` (D1 onward).
- Commit per task as `TASK-132 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never contact a real host. Placeholders only (example.internal); no `vm-1NN` strings; build
  password-like and key-like test values at run time (gitleaks).
- Full check after the last edit (biome on apps/packages/e2e and on docs with the root config,
  turbo with `--continue`; only store-postgres#test may fail); revert the token-check report.

## Phase 1

- [ ] T001 host-ssh: target provider, known-hosts lines, lazy private key (D1); tests
- [ ] T002 network-wiring + app.ts: resolve through host access per call (D2 to D4); tests SC1 to SC4
- [ ] T003 docs/proxy-routes.md (R7); full check
