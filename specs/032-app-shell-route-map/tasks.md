# Tasks: App shell and route map

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-97, spec 032.
Commit each task as `TASK-97 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Registries and routes (US2, US3)

- [x] T001 [P] Tests for `lib/sections.ts`, `lib/user-menu.ts`, `lib/entity-tabs.ts` (order, availability, landing path, sectionFor)
- [x] T002 Build the three modules; header comment in `entity-tabs.ts` explains how a card adds a tab
- [x] T003 [P] Tests for the redirects of spec D2/D3 (loader returns 301/302 with the right Location, query kept)
- [x] T004 Rewrite `app/routes.ts` per plan; add the redirect modules and `routes/home.tsx`; move Inventory to `routes/estate.tsx` and Backups to `routes/estate.reports.backups*.tsx`; update every in-app link to the new addresses
- [x] T005 Split the VM page into the entity layout and Overview, Snapshots, Backups tab routes (move code into shared components; no loss of actions, snapshots, proof form); node layout and Overview
- [x] T006 `routes/settings.tsx` with the theme choice

## Phase 2: Shell components (US1, US4, US5)

- [x] T007 [P] Tests for `lib/tree.ts` (build, top flag order per D7)
- [x] T008 Build `lib/tree.ts`
- [x] T009 [P] Component tests: header (skip link first, aria-current, Plans count text and accessible name, user menu contents, empty slots render nothing visible), entity frame (hidden empty tab, roving focus with arrows/Home/End, narrow menu button), estate tree (aria tree roles, arrow keys, Enter navigates)
- [x] T010 Build `components/shell/*` and recompose `shell.tsx`; root loader adds the pending-plan count; tree column only on estate pages; drawer under 1000 px; top bar collapse 1000–1279; bottom tab bar under 700

## Phase 3: e2e, screenshots, check

- [x] T011 Update existing e2e specs to new addresses; add `e2e/shell.spec.ts` (address walk, overlap check at five widths, drawer Escape, tab Back). Do not run e2e locally
- [x] T012 Screenshots of Estate, a VM page (Overview and Backups tabs), the user menu open, and the tree drawer, at 1440 and 390 px, light and dark, into `specs/032-app-shell-route-map/screens/`
- [x] T013 `pnpm check` (cloud quirks as in the runbook) and record totals

## Check record (T013, 2026-12-11)

`pnpm check` via turbo does not run in the cloud container ("Exec format error" on the root
`//#boundaries` task, and it replays cached logs from another worktree), so the gates ran by hand:
root `biome check .` (no errors; 220 warnings, none in new files), `biome check`, `tsc --noEmit`
and vitest in `packages/ui` (179 tests) and `apps/web` (226 tests, built SSR bundle included),
`node scripts/check-tokens.mjs` (pass), `node scripts/check-boundaries.mjs` (clean),
`react-router build` (ok). store-postgres needs Docker and was not run. e2e not run locally.
