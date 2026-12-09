# Tasks: Timestamps on live task-log lines

**Input**: `specs/005-log-timestamps/` (spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md). OC-1 = (a) capture during apply.

**Tests**: vitest in `packages/core/test/` and `apps/server/test/`; the record-store contract suite; e2e is the orchestrator's.

## Phase 1: Foundational (Blocking Prerequisites)

**Goal**: the `task-log` record type exists, and both stores prove they hold it.

- [x] T001 Add `"task-log"` to `RecordType` in `packages/core/src/ports/record-store.ts`
- [x] T002 Create `packages/core/src/domain/task-log.ts`: `TaskLogRecord`, `ServedTaskLogLine`, `ServedTaskLogPage`, `taskLogId(planId, step)` and `TASK_LOG_MAX_LINES = 5000`, per data-model.md
- [x] T003 Export the new types and helpers from `packages/core/src/index.ts`
- [x] T004 Add a `task-log` round-trip case (`put`, `get`, `compareAndSet`, stale-version conflict) to `packages/core/test/contract/record-store.contract.ts`; run the store-memory and store-postgres contract tests (postgres may skip without a database, so report which ran)
- [x] T005 Add unit tests for `taskLogId` (derived from the plan URN's uuid and the step index) in `packages/core/test/`

**Checkpoint**: `pnpm check` is green with the new type.

## Phase 2: User Story 1 - Capture lines with receive times during apply (Priority: P1)

**Goal**: the apply loop stores redacted lines with `clock()` times, drains after the final status, and never lets capture change an outcome.

- [x] T006 [US1] Add `taskLogMaxLines` to `GateOptions` (default `TASK_LOG_MAX_LINES`) in `packages/core/src/app/gate.ts`
- [x] T007 [US1] Implement `captureLog` in `packages/core/src/app/gate.ts` per plan.md: position paging, one receive time per poll, redaction, the cap and `truncated`, a write only on change, `put` then `compareAndSet`, and errors swallowed
- [x] T008 [US1] Call `captureLog` on each poll in `runStep`, and once more after a final status, setting `complete: true` before `setStep`; only when `capabilities().taskLog`
- [x] T023 [US1] Add `"task-log"` to the record-type routing lists in `apps/server/src/index.ts` and `apps/server/src/dev.ts`, and cover server start-up with the new type in a server test (found by the phase 1 dispatch: `checkRecordOwnership` requires every `RecordType` to be routed)
- [x] T009 [US1] Create `packages/core/test/gate-task-log.test.ts` with capture tests: times come from the injected clock; lines are redacted; the drain stores late lines and sets `complete`; a deadline `unknown` leaves `complete` false; the cap sets `truncated`; every `taskLog` read failing leaves the outcome unchanged (SC-003); no capture without the capability

**Checkpoint**: an apply against the fake hypervisor leaves a complete `task-log` record with timed lines.

## Phase 3: User Stories 1–3 - Serve stored times, continue live, fall back (Priority: P1)

**Goal**: reads return stored lines with `at`, continue live past an incomplete or truncated log, and fall back with no record; SSE and MCP carry `at`.

- [x] T010 [US2] Change `gate.taskLog` to return `ServedTaskLogPage` per plan.md (stored by position; continue live when not complete or truncated; fall back with `at: null` when no record) in `packages/core/src/app/gate.ts`
- [x] T011 [US2] Add read tests to `packages/core/test/gate-task-log.test.ts`: a complete record never calls the hypervisor; an incomplete record serves stored lines then live lines across the served cursor; no record falls back untimed; paging from a mid-log `fromLine` works
- [x] T012 [US1] Add `at` (omitted when null) to the SSE `line` event, and emit one `truncated` event per step, in `apps/server/src/api/plans.ts`
- [x] T013 [US1] Return `at` and `truncated` from `get_task_log` and update its description in `apps/server/src/mcp/tools/plans.ts`
- [x] T014 [US2] Add server tests in `apps/server/test/plans.test.ts`: SSE line events carry `at`; a second stream after the apply (a replay) carries the same `at` values; `get_task_log` returns `at`

**Checkpoint**: quickstart steps 1 and 4 hold in tests.

## Phase 4: User Story 2 - The plan page shows times and the truncation note (Priority: P1)

- [x] T015 [US2] Listen for the `truncated` event and render the muted note under the log in `apps/web/app/routes/plans.$id.tsx`
- [x] T016 [US2] Add a web unit test for the truncation note if the route has a test harness; otherwise record why in the report (No route test harness exists: `apps/web/test` holds component tests only, and none mounts a route with an EventSource.)
- [x] T017 [US2] Assert that the task log shows at least one time cell after apply in `e2e/quickstart.spec.ts` (do not run e2e)

## Phase 5: Polish & Cross-Cutting Concerns

- [x] T018 Append a dated amendment note to `specs/001-vm-lifecycle/contracts/record-store-port.md` pointing to `specs/005-log-timestamps/contracts/record-store-task-log.md` (accepted text unchanged)
- [x] T019 Append a dated note to `specs/002-design-system/spec.md`: FR-016's live timestamps are delivered by spec 005 (accepted text unchanged)
- [x] T020 Update any other doc that states the SSE line shape or the `get_task_log` result (see plan.md, Docs)
- [x] T021 Run `pnpm check`
- [x] T022 Run the quickstart and the e2e suite in both colour schemes against the demo stack (orchestrator)

## Dependencies

- Phase 1 blocks every later phase.
- Phase 2 before Phase 3, because reads are tested against records the capture writes.
- Phase 4 depends on Phase 3's SSE events.
- T022 is the orchestrator's, after all implementation.

## Dispatch grouping

- One implementer dispatch each for Phase 1, Phase 2 and Phase 3.
- Phases 4 and 5 (T015–T021) run as one dispatch, a recorded grouping call: they are a small UI
  change plus doc notes.
- T022 is the orchestrator's.
