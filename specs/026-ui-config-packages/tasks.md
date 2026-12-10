# Tasks: Shared UI and configuration packages

**Input**: `specs/026-ui-config-packages/` (spec.md, plan.md)

**Tests**: the existing component tests, the token check and the CSS comparison are the tests.

## Phase 1: User Story 1 - The web app renders from `packages/ui` (Priority: P1)

- [x] T001 [US1] Record the baselines per plan.md "Before anything moves": built client CSS copy, per-package test counts, Biome file count
- [x] T002 [US1] Create `packages/ui` (manifest, tsconfig, Vitest config, shadcn `components.json`) and wire it into the workspace
- [x] T003 [US1] `git mv` the primitives, design-system components, helpers, token styles and contrast pairs; cut `theme.css` out of `app.css`; make imports inside the package relative
- [x] T004 [US1] Repoint every import in `apps/web` to `@infra-plane/ui`; update `app.css` with the imports and the Tailwind `@source` line; move dependencies between manifests
- [x] T005 [US1] Move the component tests into `packages/ui/test`; confirm the summed test count matches T001
- [x] T006 [US1] Update `scripts/check-tokens.mjs`, `scripts/check-boundaries.mjs` and their `turbo.json` inputs; prove SC-004's two faults bite
- [x] T007 [US1] Build the web app; compare the client CSS rule set with the T001 copy; confirm the server bundle contains the UI code and `ssr.test.ts` passes
- [x] T008 [US1] Update paths in `docs/design/design-system/*.md`

## Phase 2: User Story 2 - Shared configuration lives in `packages/config` (Priority: P2)

- [ ] T009 [US2] Create `packages/config` and move the shared TypeScript, Vitest and Biome settings into it
- [ ] T010 [US2] Repoint every package's `tsconfig.json`, `tsconfig.test.json` and `vitest.config.ts`; root Biome files extend the shared rules
- [ ] T011 [US2] Update `turbo.json` inputs; prove a change to the shared TypeScript settings re-runs every package's `build` and `typecheck`; verify the `tsc -b` build-info behaviour

## Phase 3: Polish & Cross-Cutting Concerns

- [ ] T012 Run `pnpm check --continue`, `pnpm format`, and compare the Biome file count and test totals with T001; list every file added or removed

## Dependencies

- Phases run in order. Phase 1 is one dispatch. Phases 2 and 3 are one dispatch (a recorded grouping call).
