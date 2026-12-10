# Tasks: Q&A stream lifecycle

**Input**: `specs/014-qa-stream-lifecycle/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator.

## Phase 1: User Story 1 - A quiet stream stays open (Priority: P1)

- [x] T001 [US1] Add failing tests: a quiet Q&A stream receives `: heartbeat` comments at the interval; no heartbeat after `done`, in `apps/server/test/qa-api.test.ts`
- [x] T002 [US1] Share `HEARTBEAT_MS` and add the heartbeat to the `/turns` stream per plan.md in `apps/server/src/api/{qa,inventory}.ts`; tests pass

## Phase 2: User Story 2 - Shutdown lets judges finish (Priority: P1)

- [x] T003 [US2] Add failing tests for the shutdown drain helper: resolves when all work resolves; resolves at the grace when work hangs
- [ ] T004 [US2] Expose the single Q&A service's `idle` to `apps/server/src/index.ts` and make shutdown drain `[gate.idle(), qaService.idle()]` per plan.md; tests pass

## Phase 3: User Story 3 - A client that leaves does not lose the turn (Priority: P1)

- [ ] T005 [US3] Add the client-abort test per plan.md in `apps/server/test/qa-api.test.ts`; fix the route if it fails
- [ ] T006 Run `pnpm check` and `bash scripts/check-denylist.sh`

## Phase 4: Polish & Cross-Cutting Concerns

- [ ] T007 E2E in light and dark against a fresh demo stack (orchestrator)

## Dependencies

- Phases 1 to 3 are small and touch the same server files: one dispatch (recorded grouping).
- T007 is the orchestrator's, after implementation.
