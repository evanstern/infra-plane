# Tasks: Q&A web fixes

**Input**: `specs/019-qa-web-fixes/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator.

## Phase 1: Keyboard popover and live regions (US1, US2)

- [x] T001 [US1] Add failing tests in `apps/web/test/citation-chip.test.tsx`: Enter and Space open the popover; Tab stays inside and reaches "Open original"; Escape closes and returns focus to the chip and no card reopens; focus alone opens no card; the popover is labelled; `onOpen` fires on popover open; hover still opens the hover card
- [x] T002 [US1] Extract `CitationCard`, add the controlled popover per plan.md; T001 passes
- [x] T003 [US2] Add failing tests in `apps/web/test/qa-conversation.test.tsx`: the answer container is not live; the searching line is `role="status"`; the turn announce node reads "Answer finished." only after a final status with sentences
- [x] T004 [US2] Scope the live regions per plan.md; T003 passes

## Phase 2: ask() hang, freshness once, tokens (US3, US4)

- [x] T005 [US3] Add a failing test: `ask()` rejects when the stream ends before a `turn` event, and the page leaves the busy state
- [x] T006 [US3] Reject in `ask()` per plan.md; T005 passes
- [x] T007 [US4] Add a failing test: two chips in two sentences of one answer cause one `loadFreshness` call
- [x] T008 [US4] Lift `useFreshness` to `TurnView` and apply the token table per plan.md; T007 passes

## Phase 3: Polish & Cross-Cutting Concerns

- [x] T009 Run `pnpm check` and `bash scripts/check-denylist.sh`
- [ ] T010 E2E in light and dark against a fresh demo stack (orchestrator)

## Dependencies

- Phase 1 before Phase 2: both touch `qa-conversation.tsx`.
- Two dispatches: phase 1, then phase 2 plus T009 (recorded grouping).
