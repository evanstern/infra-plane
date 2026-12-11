# Tasks: Signal additions shared by the product screens

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-101, spec 031.
Commit each task as `TASK-101 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: The gate (User Story 1)

- [x] T001 Extract rules 1 to 4 from `scripts/check-tokens.mjs` into `scripts/lib/state-rules.mjs` (`checkStateRules(states, spec)`), messages unchanged; `pnpm tokens` still passes
- [x] T002 [P] Write `packages/ui/test/state-rules.test.ts` covering spec US1 scenarios 1 to 6 (fails on rule 5 and the danger names until T003 and T004)
- [x] T003 Add `expired` and `down` to `reservedHues.danger.states` and the `viewSets` list in `packages/ui/src/styles/contrast-pairs.json`
- [x] T004 Implement rule 5 in `scripts/lib/state-rules.mjs`; update the header comment of `check-tokens.mjs`
- [x] T005 Change the four Backup flag icons in `packages/ui/src/lib/states.ts`, add the four `IconKey`s, map them in `components/ds/icons.tsx`; update tests asserting the old icons; `pnpm tokens` and the new tests pass

## Phase 2: Diff view and count as text (User Stories 2 and 3)

- [x] T006 [P] Write `packages/ui/test/diff-view.test.tsx` (plan §4)
- [x] T007 Build `packages/ui/src/components/ds/diff-view.tsx` and export it; declare its two pairs in `contrast-pairs.json`
- [x] T008 [P] Write `packages/ui/test/count-text.test.tsx` (plan §5)
- [x] T009 Build `packages/ui/src/components/ds/count-text.tsx` and export it

## Phase 3: Gallery, README, report

- [x] T010 Add the "Diff view" and "Count as text" sections to `apps/web/app/routes/design.tsx`, placeholders only
- [x] T011 Update `docs/design/design-system/README.md` (rule 4 wording, rule 5 and view sets, Diff view, Count as text)
- [x] T012 Regenerate `docs/design/design-system/token-check-report.md` with `pnpm tokens`; run `pnpm exec biome format --write docs/`
- [x] T013 Screenshot `/design` sections (Diff view, Count as text, Backup flag pills) in light and dark at 1280 px into `specs/031-signal-shared-additions/screens/`
- [ ] T014 Run `pnpm check` (cloud quirks: `npm_config_manage_package_manager_versions=false TURBO_TELEMETRY_DISABLED=1`; store-postgres failures without Docker are the known baseline) and record totals in the final report
