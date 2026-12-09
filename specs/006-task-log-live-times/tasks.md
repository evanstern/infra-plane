# Tasks: Live task-log viewers see stored times; the drain reads every page

**Input**: `specs/006-task-log-live-times/` (spec.md, plan.md, quickstart.md)

**Tests**: `packages/core/test/gate-task-log.test.ts`; e2e by the orchestrator.

## Phase 1: User Story 1 - A live viewer sees every line with its time (Priority: P1)

- [x] T001 [US1] Add failing tests: a running step whose record lags returns no lines and the same cursor without reading the hypervisor; a running step with no record returns an empty page without reading the hypervisor; a reader polling faster than the capture receives only timed lines, none skipped or repeated, in `packages/core/test/gate-task-log.test.ts`
- [x] T002 [US1] Serve stored lines only for a running step when the task-log capability is declared, in `gate.taskLog` in `packages/core/src/app/gate.ts`
- [x] T003 [US1] Adjust any spec 005 test that asserted live continuation for a running step, and confirm the finished-step cases (US3) pass unchanged

## Phase 2: User Story 2 - A long log is captured to its end (Priority: P1)

- [x] T004 [US2] Add failing tests: a poll with several unread pages stores them all; a final log of several pages is stored complete; the cap reached mid-pages sets truncated with the cursor after the last stored line; a page that does not advance stops the loop, in `packages/core/test/gate-task-log.test.ts`
- [x] T005 [US2] Replace the single page read in `makeCapture` with the bounded page loop from plan.md, in `packages/core/src/app/gate.ts`
- [x] T006 Run `pnpm check`

## Phase 3: Polish & Cross-Cutting Concerns

- [x] T007 Run the e2e suite in both colour schemes against a fresh demo stack (orchestrator)
- [x] T008 Append a dated note to `specs/005-log-timestamps/spec.md` saying spec 006 closes the live-viewer and multi-page gaps (accepted text unchanged)

## Dependencies

- Phase 1 and Phase 2 both edit `gate.ts` and the same test file. They run as one dispatch, a recorded grouping call.
- T007 and T008 are the orchestrator's, after implementation.
