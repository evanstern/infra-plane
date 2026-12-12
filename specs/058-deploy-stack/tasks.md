# Tasks: Deploy a stack (spec 058, TASK-59)

**Input**: spec set in this directory. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read the spec set first; do not change it; record deviations in
  `deviations.md` (D1 onward).
- Commit per task as `TASK-59 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- No e2e locally. Never run a real runner or contact a real host; fixtures use fake executables.
  Placeholders only; no `vm-1NN` strings. Full check (`--continue`, only store-postgres may fail);
  revert the token-check report.

## Phase 1: Contracts and ports

- [x] T001 packages/contracts/src/deploys.ts; stack target and actions in plans.ts; error codes; tests
- [ ] T002 Port `deploy-runner` and its contract suite; desired-state port gains `revision` and `files` (contract suite cases)

## Phase 2: Adapters

- [ ] T003 [P] packages/deploy-fake (scripted events, previews, failures; demo)
- [ ] T004 packages/deploy-exec: ansible, compose, script over one argument-vector exec core with deadline, env allowlist and redaction (R3), tested with fake executables
- [ ] T005 iac-dir git revisions and old files (R2) against a fixture git repo; desired-fake two shop revisions

## Phase 3: Core

- [ ] T006 Gate family `stack` (deploy, rollback; previews; fingerprint R5; streaming R4); tests
- [ ] T007 Deploy records, Timeline source events, `list_deploys`, `plan_change` stack actions, Inbox kind `deploy.failed`; golden tool lists; tests
- [ ] T008 Redaction test (FR-006, SC-002)

## Phase 4: Server and API

- [ ] T009 Config `IP_DEPLOY_FILE`, `IP_DEPLOY=fake`; wiring; routes; demo compose; tests

## Phase 5: Web

- [ ] T010 Stack Deploy action; plan previews; tests
- [ ] T011 Changes tab deploy history with rollback; `deploy.failed` evidence body; tests

## Phase 6: E2E and docs

- [ ] T012 e2e/deploy.spec.ts (quickstart 1 to 5)
- [ ] T013 docs/deploy-runners.md per FR-010; README; deploy.md
