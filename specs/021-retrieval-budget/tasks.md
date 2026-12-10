# Tasks: Retrieval budget

**Input**: `specs/021-retrieval-budget/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator.

## Phase 1: Live reservation and the skipped record (US1, US2)

- [x] T001 [US1] Add failing `allocateHandles` tests for US1 scenarios 1 to 5
- [x] T002 [US1] Implement the live reservation in `domain/handles.ts` per plan.md; T001 passes
- [x] T003 [US2] Add failing tests: a turn with skipped chunks stores `budgetSkipped` (one entry per item, rank order); none skipped stores `[]`; an old record reads `[]`
- [x] T004 [US2] Add the `budgetSkipped` field and fill it in `qa.ts` per plan.md; T003 passes

## Phase 2: Carried dedupe, live-wins test, notes (US3, US4)

- [x] T005 [US3] Add failing tests: a kept carried document chunk returned again keeps its one handle and uses no slot; a cap-dropped carried chunk returned again is allocated; a live chunk is not deduplicated
- [x] T006 [US3] Remove duplicates before allocation per plan.md; T005 passes
- [x] T007 [US4] Add the live-wins prompt test under budget pressure (16+ documents ranked above the live chunk); confirm it fails with the reservation reverted
- [x] T008 Add the dated notes to `specs/007-cited-qa/spec.md` (FR-013) and `data-model.md`
- [x] T009 Run `pnpm check` and `bash scripts/check-denylist.sh`
- [ ] T010 E2E in light and dark against a fresh demo stack (orchestrator)

## Dependencies

- Phase 1 before Phase 2: both edit the allocation call in `qa.ts`.
- Two dispatches: phase 1, then phase 2 (recorded grouping).
