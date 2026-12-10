# Tasks: Turborepo over the pnpm workspace

**Input**: `specs/024-turborepo/` (spec.md, plan.md)

**Tests**: the existing suite is the test. Its totals must not change.

## Phase 1: User Story 1 - `pnpm check` runs through Turborepo (Priority: P1)

- [x] T001 [US1] Record the baseline before any change: `pnpm exec tsc -b`, then the passed and skipped totals of `pnpm test`, and the file count of `pnpm lint`
- [x] T002 [US1] Add `turbo` as an exact root devDependency per plan.md "Dependency"; add `.turbo` to `.gitignore` and `.dockerignore`
- [x] T003 [US1] Add `tsconfig.test.base.json` and a `tsconfig.test.json` in every library and server package; delete the root `tsconfig.test.json`
- [x] T004 [US1] Add `vitest.shared.ts` and a `vitest.config.ts` in every package; delete the root `vitest.config.ts`; rewrite `test:live` in `packages/hypervisor-proxmox`
- [x] T005 [US1] Add `build`, `typecheck`, `test` and `lint` scripts to every package, and `lint:root` at the root
- [x] T006 [US1] Add `turbo.json` per plan.md and point the root `check`, `lint`, `typecheck` and `test` scripts at `turbo run`
- [x] T007 [US1] Run `pnpm check`; confirm the test totals and the Biome file count match T001

## Phase 2: User Story 2 - Unchanged work is skipped (Priority: P1)

- [x] T008 [US2] Run `pnpm check` twice and confirm the second run restores every task from the cache; fix inputs and outputs until it does, including the `tsc -b` build-info check in plan.md
- [x] T009 [US2] Touch a source file in `packages/source-fake`, run `pnpm check`, and confirm only that package and its dependents re-run; revert the touch

## Phase 3: User Story 3 - CI and the image build use the same graph (Priority: P2)

- [x] T010 [US3] Cache `.turbo` in the `check` job of `.github/workflows/ci.yml` per plan.md "CI"
- [x] T011 [US3] Update the `Dockerfile` build line per plan.md "Image"

## Phase 4: Polish & Cross-Cutting Concerns

- [ ] T012 Prove the check bites: introduce each of the five faults of spec.md User Story 1 in turn, confirm `pnpm check` exits nonzero, remove it, and record the five results in the final report (no commit of the faults)
- [ ] T013 Confirm `git diff --stat origin/main` shows no file under any `src/` or `apps/web/app/` (FR-010), and that `pnpm format` leaves the tree unchanged

## Dependencies

- Phases run in order. Phases 1 to 4 touch the same configuration files and run as one dispatch, a recorded grouping call.
