# Tasks: Level 3 never stays running

**Input**: `specs/012-level3-settle/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator.

## Phase 1: User Story 1 - A restart settles every open answer (Priority: P1)

- [x] T001 [US1] Add failing tests in `packages/core/test/qa-restart.test.ts`: a `running` answer created 1 s before the sweep is closed as `deadline` with its checking citations `not-verified`/`interrupted`; a `streaming` answer's checking citations become `not-verified`/`interrupted`; a finished answer is untouched
- [x] T002 [US1] Remove the age gate and add the shared `settleChecking` helper per plan.md in `packages/core/src/app/qa-recover.ts`; update callers that pass `judgeDeadlineMs`; tests pass

## Phase 2: User Story 2 - A judge store failure is visible (Priority: P2)

- [x] T003 [US2] Add failing tests: a store failing during judging calls `onJudgeError` once with the answer id and code (`packages/core/test/qa-answer.test.ts` or `qa-judge.test.ts`); a throwing hook does not break the turn
- [x] T004 [US2] Add `QaOptions.onJudgeError` in `packages/core/src/app/qa.ts` and wire the server's `console.error` line; tests pass

## Phase 3: User Story 3 - A reloaded page catches up (Priority: P1)

- [ ] T005 [US3] Add failing tests in `apps/web/test/qa-history.test.tsx` with fake timers: a not-final past turn triggers a refetch after 3 s; a final refetch stops polling; `stopHistory` stops polling; 40 refetches stop polling
- [ ] T006 [US3] Implement `isFinal`, the poll and `stopHistory` per plan.md in `apps/web/app/lib/{qa-review,qa-session}.ts` and the effect cleanup in `apps/web/app/components/qa-conversation.tsx`; tests pass

## Phase 4: Polish & Cross-Cutting Concerns

- [ ] T007 Append the dated amendment note to `specs/007-cited-qa/data-model.md`
- [ ] T008 Run `pnpm check` and `bash scripts/check-denylist.sh`
- [ ] T009 E2E in light and dark against a fresh demo stack (orchestrator)

## Dependencies

- Dispatch only after TASK-16 (spec 011) merges and `origin/main` is merged into this branch: Phase 1 uses `level3Reason`.
- Phases 1 and 2 are core-side and small: one dispatch (recorded grouping). Phases 3 and 4 (T006-T008): one dispatch.
