# Tasks: Scheduled drift detection (spec 073, TASK-60)

**Input**: spec set in this directory. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read the spec set first; do not change it; record deviations in
  `deviations.md` (D1 onward).
- Commit per task as `TASK-60 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never run a real terraform/tofu, runner or host; fixtures use fake executables. Placeholders
  only; no `vm-1NN` strings; build password-like test values at run time (gitleaks). Full check
  (`--continue`, only store-postgres may fail); revert the token-check report.

## Phase 1: Contracts and port

- [x] T001 contracts drift-checks.ts (records, views, IaC findings, error words); drift.ts evidence kinds; tests
- [x] T002 Port `iac-runner` (`describe`, `checkDrift(workspace, deadline)`) and its contract suite

## Phase 2: Adapters

- [x] T003 [P] packages/iac-fake (one in-sync and one drifted workspace; failures scriptable; demo)
- [x] T004 packages/iac-terraform: argv exec with deadline, env allowlist, redaction; parses `resource_drift` JSON lines (R1); exit codes 0/1/2; tested with fake `terraform` and `tofu` executables

## Phase 3: Core

- [x] T005 drift-check service and records; config drift via deploy-runner `check-diff` at last deployed revision; overlap skip (R5)
- [x] T006 `drift.check` job kind; reconcile (one open plan per stack, declared revision, requester "drift.check"); `reconcile-setting` records layered over config
- [x] T007 Inbox: `drift.detected` evidence kinds, new `iac.drifted`; operations `get_drift` extended and `list_drift_checks`; golden tool lists; tests
- [ ] T008 Redaction test (FR-012)

## Phase 4: Server and API

- [ ] T009 Config `IP_IAC_FILE`, `IP_IAC=fake`; wiring; job kind registration; routes; demo compose; tests

## Phase 5: Web

- [ ] T010 Drift report Last checked and Infrastructure section; stack Changes config diff; stack reconcile switch (operator only, shows its source); `iac.drifted` evidence body; tests

## Phase 6: E2E and docs

- [ ] T011 e2e/drift-checks.spec.ts (quickstart 1 to 4)
- [ ] T012 docs/iac-runners.md and docs/drift-checks.md per FR-011; README; deploy.md
