# Tasks: Assistant panel

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-99, spec 033.
Commit each task as `TASK-99 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Registry, mode, provider (US2, US3 rules)

- [ ] T001 [P] Tests for `lib/views.ts` and `lib/assistant-mode.ts`
- [ ] T002 Build `lib/views.ts` (with route `handle.view` on the routes plan.md lists) and `lib/assistant-mode.ts`; root loader reads the mode cookie
- [ ] T003 [P] Provider tests: open/close, overlay closes on navigation, docked stays, view tracking, "Now looking at" rules (one card, removal, marker on ask, none when empty)
- [ ] T004 Build `components/assistant/assistant-provider.tsx` and wrap the shell with it

## Phase 2: Panel UI (US1, US2, US3, US4)

- [ ] T005 [P] Component tests: button (shortcut, focus in and back, disabled on Ask), panel header, context bar (expand, Escape, live region), cards, suggestion slot states, sheet and minimised bar
- [ ] T006 Build the button, panel, context bar, cards and suggestion slot, reusing `QaConversation` (panel variant, no fork); docked layout beside the page from 1000 px; tree hidden when docked under 1600 px
- [ ] T007 Build the narrow sheet and minimised bar; Settings mode choice

## Phase 3: e2e, screenshots, check

- [ ] T008 `e2e/assistant-panel.spec.ts` per plan (not run locally)
- [ ] T009 Screenshots: panel docked empty and answered at 1440 (light, dark), "Now looking at" after a page change at 1440, context bar expanded, overlay at 1280, sheet and minimised bar at 390, into `specs/033-assistant-panel/screens/`
- [ ] T010 `pnpm check` and record totals
