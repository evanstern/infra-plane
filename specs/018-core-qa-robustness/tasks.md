# Tasks: Core Q&A robustness

**Input**: `specs/018-core-qa-robustness/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator: every server read now parses.

## Phase 1: Stream cleanup and parse on read (US1, US2)

- [x] T001 [US1] Add failing tests with a hand-rolled stream object (plan.md): a throw inside the answer loop returns the generator once and the turn ends `failed`; the no-support stop returns it once; a normal end does not call `return()` again; a throwing `return()` changes nothing
- [x] T002 [US1] Close the generator in a `finally` per plan.md; T001 passes
- [ ] T003 [US2] Add failing tests: an old record (no `cutOff`, `heading`, `level3Reason`) reads with defaults through review, recovery and freshness; a record `run()` wrote round-trips equal; a malformed record throws naming its id; recovery skips and counts a malformed record and recovers the rest
- [ ] T004 [US2] Add `parseAnswerRecord`, `qa-records.ts` (`pageAnswers`, `getAnswerRecord`), and route every answer read through them per plan.md; drop the `qa-review.ts` workaround; add `invalid` to the recovery result and the server log line; T003 passes

## Phase 2: Judge writes, lint, notes (US3, US4)

- [ ] T005 [US3] Add failing tests in the judge suite: a conflicting writer's `state` change survives a judge retry; the deadline decision follows the injected clock
- [ ] T006 [US3] Fix `write` and the clock per plan.md; T005 passes
- [ ] T007 [US4] Clear the Biome warnings in the Q&A files
- [ ] T008 Add the dated note to `specs/007-cited-qa/data-model.md`
- [ ] T009 Run `pnpm check` and `bash scripts/check-denylist.sh`
- [ ] T010 E2E in light and dark against a fresh demo stack (orchestrator)

## Dependencies

- Phase 1 before Phase 2: the judge fix uses `parseAnswerRecord`.
- Two dispatches: phase 1, then phase 2 (recorded grouping).
