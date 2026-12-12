# Tasks: Hermes adapter against the real runs API

## Phase 1: Core

- [x] T001 `recordPlan` in the run service, with tests (SC1; zero and several open runs; unknown key)
- [x] T002 `plan_change` reports the plan for agent actors; a failure there never fails the plan
- [x] T003 The one-hold-per-plan guard, with a test (SC2)

## Phase 2: Adapter

- [x] T004 Field names and previews (D7), fixtures in the true wire shape
- [x] T005 Seq from the payload (D5, D6), cursor never below `after`, `replay.truncated`
- [x] T006 Resume by session (D4)

## Phase 3: Docs and gates

- [ ] T007 `docs/deploy.md`: the pull-timer note
- [ ] T008 `pnpm check`, deny-list, golden file unchanged
