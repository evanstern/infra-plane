# Tasks: Command bar

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-100, spec 035.
Commit each task as `TASK-100 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Search and registry

- [x] T001 [P] Tests for `lib/command-search.ts` and `lib/commands.ts`
- [x] T002 Build both modules (extract VM action availability into a shared helper if inline)

## Phase 2: The bar

- [x] T003 [P] Component tests: open/close, focus return, keyboard, scope chip, Run navigation, Ask hand-off, no non-GET requests; VM Overview `?run=` prompt
- [x] T004 Build `components/command-bar/*`, fill the header slot, the provider's `askText`, Ask-screen hand-off, and the VM Overview `?run=` prompt

## Phase 3: e2e, screenshots, check

- [x] T005 `e2e/command-bar.spec.ts` (not run locally)
- [x] T006 Screenshots: bar open with results at 1440 (light, dark), with a scope chip on a VM page, the Run prompt on the VM page, the icon button at 390, into `specs/035-command-bar/screens/`
- [x] T007 `pnpm check` and record totals
