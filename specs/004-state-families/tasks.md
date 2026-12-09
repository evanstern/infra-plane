# Tasks: State-table families for node status, VM lock and agent-key status

**Input**: `specs/004-state-families/` (spec.md, plan.md, quickstart.md). OC-2 approved 2026-12-09.

**Tests**: unit tests in `apps/web/test/status-badge.test.tsx`; the token check; the gallery e2e (orchestrator).

## Phase 1: Foundational (Blocking Prerequisites)

**Goal**: the table, icons, reserved list and badge support the new families; the token check passes.

- [x] T001 Extend `Family` and `IconKey` and append the seven entries from plan.md in `apps/web/app/lib/states.ts`
- [x] T002 [P] Add `"offline"` to `reservedHues.danger.states` in `apps/web/app/styles/contrast-pairs.json`
- [x] T003 [P] Map `Lock` and `LockOpen` from `lucide-react` in `apps/web/app/components/ds/icons.tsx`
- [x] T004 Add the optional `detail` prop to `apps/web/app/components/ds/status-badge.tsx`
- [x] T005 Add unit tests for `detail`, an unseen lock value without a warning, and an empty detail in `apps/web/test/status-badge.test.tsx`
- [x] T006 Run `node scripts/check-tokens.mjs` and `pnpm --filter web test`; commit the regenerated `docs/design/design-system/token-check-report.md`

**Checkpoint**: the token check passes with 35 entries in 10 families.

## Phase 2: User Story 1 - Read node status at a glance (Priority: P1)

- [x] T007 [US1] Render the Node pill in the node header of `apps/web/app/routes/inventory.tsx`

## Phase 3: User Story 2 - See which VMs are locked and why (Priority: P1)

- [x] T008 [US2] Render the VM lock `locked` pill with `detail` in the VM row of `apps/web/app/routes/inventory.tsx` and remove its `Badge` import
- [x] T009 [US2] Render `locked` with `detail` or `unlocked` in the header of `apps/web/app/routes/vms.$vmid.tsx` and remove its `Badge` import

## Phase 4: User Story 3 - Tell active keys from revoked ones (Priority: P2)

- [x] T010 [US3] Render the Agent key pill in the status cell of `apps/web/app/routes/agent-keys.tsx` and remove its `Badge` import
- [x] T019 [US3] Update e2e assertions on the old stock-badge text (`"Revoked"`, `"Active"`, lock or node text) to the new pill labels in `e2e/*.spec.ts` (found by the orchestrator's e2e run: `quickstart.spec.ts:209` expects "Revoked")
- [x] T011 Confirm `grep -rn "components/ui/badge" apps/web/app/routes` returns nothing; run `pnpm check`

## Phase 5: User Story 4 - The gallery shows the new families (Priority: P2)

- [x] T012 [US4] Add the `locked: backup` sample row and update any count text to 35 entries in 10 families in `apps/web/app/routes/design.tsx`
- [x] T013 [P] [US4] Change the state count from 28 to 35 in `e2e/gallery.spec.ts` (do not run e2e)
- [x] T014 [P] [US4] Update the entry count, the family table and the `detail` prop in `docs/design/design-system/README.md`
- [x] T015 [P] [US4] Append a dated amendment note to `specs/002-design-system/spec.md` (accepted text unchanged)
- [x] T016 Run `pnpm check`

## Phase 6: Polish & Cross-Cutting Concerns

- [ ] T017 Run the quickstart in the demo stack, both themes (orchestrator)
- [ ] T018 Run the gallery and quickstart e2e in both colour schemes (orchestrator)

## Dependencies

- Phase 1 blocks every later phase.
- Phases 2–4 are one-line route edits on two files. They run as one dispatch (recorded grouping call).
- Phase 5 depends on Phase 1 only.
- Phase 6 is orchestrator verification after all implementation.

## Dispatch grouping

- Dispatch A: Phase 1.
- Dispatch B: Phases 2–4, a recorded grouping call because they are small route edits.
- Dispatch C: Phase 5.
- Phase 6 is the orchestrator's.
