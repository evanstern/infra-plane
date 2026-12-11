# Tasks: Inbox

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-98, spec 034.
Commit each task as `TASK-98 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Core, records, operations, API (US1, US3, US5)

- [x] T001 [P] Unit tests for `domain/inbox.ts` (rank, fingerprint, dispositions)
- [x] T002 Build `domain/inbox.ts`; add `inbox-disposition` to `RecordType`; memory and Postgres stores accept it (migration if needed)
- [x] T003 [P] Tests for the kinds of spec D2 and a registered test kind
- [x] T004 Build the kind registry and the six kinds
- [x] T005 [P] Service tests: list, item, snooze, dismiss, undo (one audit entry each), quiet, counts
- [x] T006 Build the Inbox service and wire it in the composition root
- [x] T007 Contracts `packages/contracts/src/inbox.ts`; operations `app/operations/inbox.ts` registered with effect classes; tests
- [x] T008 API routes `apps/api/src/api/inbox.ts` with tests

## Phase 2: Design system and web (US1-US4)

- [x] T009 Check family in `states.ts` and icons; token check passes
- [x] T010 [P] Web tests: list, groups and counts, evidence view, forms, Show/Undo, Quiet panel, top bar count, `/` → `/inbox`
- [x] T011 Build the routes and `components/inbox/*`; Inbox available in `sections.ts`; evidence-body registry; Ask about this

## Phase 3: e2e, screenshots, check

- [x] T012 `e2e/inbox.spec.ts`; update e2e that assumed `/` lands on Estate (not run locally)
- [x] T013 Screenshots: Inbox wide with an item selected and with the Quiet panel (1440, light and dark), snooze form, Show list, narrow list and pushed evidence page (390), into `specs/034-inbox/screens/`
- [x] T014 `pnpm check` and record totals (90 of 91 tasks pass; only store-postgres fails, the no-Docker baseline. Tests: core 624, server 287, web 327, ui 194, contracts 81, api 11)
