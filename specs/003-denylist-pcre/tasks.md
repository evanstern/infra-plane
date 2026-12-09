# Tasks: Deny-list scan uses one regex dialect and fails closed

**Input**: `specs/003-denylist-pcre/` (spec.md, plan.md, research.md, quickstart.md)

**Tests**: the self-test is the test suite for this script; its cases are written first.

## Phase 1: Self-test first (User Story 3, Priority: P2)

**Goal**: the self-test describes the fixed behaviour and fails against the current script.

- [ ] T001 [US3] Add the word-boundary file match case (`\bzz-private-host\b` → exit 1) to `scripts/test-check-denylist.sh`
- [ ] T002 [US3] Add the word-boundary non-match case (`zz-private-hostname` only → exit 0) to `scripts/test-check-denylist.sh`
- [ ] T003 [US3] Add the word-boundary commit-message case (`BASE` set → exit 1) to `scripts/test-check-denylist.sh`
- [ ] T004 [US3] Add the invalid-pattern case (`zz-private-host[` → exit 3, no pattern text printed) to `scripts/test-check-denylist.sh`
- [ ] T005 [US3] Run the self-test against the unchanged script and confirm the new cases fail on macOS (record the failing case names in the commit message)

**Checkpoint**: the self-test fails for the reasons the card names.

## Phase 2: One dialect, fail closed (User Stories 1 and 2, Priority: P1)

**Goal**: the scan uses PCRE for both checks and exits 3 on an unusable pattern.

- [ ] T006 [US1] Switch the tracked-file check to `git grep -n -I -i -P`, capturing the exit code explicitly, in `scripts/check-denylist.sh`
- [ ] T007 [US1] Replace the per-commit message loop with one `git log --format=%H -i -P --grep` range query per pattern in `scripts/check-denylist.sh`
- [ ] T008 [US2] Record patterns that exit with an evaluation error in either check; after the loop print `pattern #<n> could not be evaluated` per pattern and exit 3 in `scripts/check-denylist.sh`
- [ ] T009 [US2] Add the PCRE probe before the loop (exit 3 with a named cause) in `scripts/check-denylist.sh`
- [ ] T010 [US2] Discard all git stderr in both checks so no pattern text reaches the output in `scripts/check-denylist.sh`
- [ ] T011 Update the header comment: patterns are case-insensitive Perl-compatible regex; exit 3 listed, in `scripts/check-denylist.sh`
- [ ] T012 Run `bash scripts/test-check-denylist.sh` and confirm every case prints `ok`

**Checkpoint**: the self-test passes on macOS; quickstart step 1 holds.

## Phase 3: Polish

- [ ] T013 Run `bash scripts/check-denylist.sh` against the operator's local deny-list (orchestrator only; a new hit goes to the operator)
- [ ] T014 Confirm CI's `denylist` job passes on the PR (self-test and real scan on Ubuntu)

## Dependencies

- Phase 1 before Phase 2: the cases must fail first.
- T013 and T014 are orchestrator steps after implementation.

## Dispatch grouping

Phases 1 and 2 touch the same two small files and run as one implementer dispatch. This is a
recorded grouping call (sweep runbook dispatch rules), not the default of one dispatch per phase.
