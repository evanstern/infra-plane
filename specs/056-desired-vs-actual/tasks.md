# Tasks: Desired vs actual (spec 056, TASK-48)

**Input**: spec set in this directory. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read the spec set first; do not change it; record deviations
  in `deviations.md` (D1 onward).
- Commit per task as `TASK-48 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- No e2e locally. Never contact any real host or repository. Placeholders only; no `vm-1NN`
  strings. Full check (`--continue`, only store-postgres may fail); revert the token-check report.

## Phase 1: Contracts and port

- [x] T001 packages/contracts/src/drift.ts (data model) and error codes; runtime workload `unit`; tests
- [x] T002 Port `desired-state` and its contract suite (list, describe, unreadable file reported, roles)

## Phase 2: Adapters

- [x] T003 [P] packages/desired-fake (demo per quickstart) and runtime-fake `unit` values
- [x] T004 packages/desired-iac-dir (layout manifest, host map, `yaml` parser with file and line errors) against fixture directories
- [x] T005 [P] catalog desired-state adapter (placement only) in core or its own package; runtime-docker fills `unit` from the compose service label

## Phase 3: Core, server, API

- [x] T006 Drift service per FR-004 and research R3, R4 (findings, states, sources status); fact disagreements; tests
- [x] T007 Operation `get_drift`; inbox kind `drift.detected`; golden tool lists; tests
- [x] T008 Config `IP_DESIRED_STATE_FILE`, `IP_DESIRED_STATE=fake`; wiring; routes; demo compose; tests

## Phase 4: Web

- [ ] T009 Drift family pills; `/estate/reports/drift` with sources line; Estate reports row link; `handle.view`; assist profile `estate.drift`; tests
- [ ] T010 Stack Changes tab section; service Docs tab disagreements; tests

## Phase 5: E2E and docs

- [ ] T011 e2e/drift.spec.ts (quickstart 1 to 4)
- [ ] T012 docs/desired-state.md per FR-011 (one section per adapter: reads, keys, example, verify); README; deploy.md
