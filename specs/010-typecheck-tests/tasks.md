# Tasks: `pnpm check` type-checks test files

**Input**: `specs/010-typecheck-tests/` (spec.md, plan.md)

**Tests**: the type-check itself is the test; `pnpm check` must pass.

## Phase 1: User Story 1 - A type error in a test file fails the check (Priority: P1)

- [ ] T001 [US1] Add `tsconfig.test.json` at the root per plan.md, and confirm `tsc -p tsconfig.test.json` resolves workspace imports to source (record the error count it reports)
- [ ] T002 [US1] Extend the root `typecheck` script in `package.json` to run `tsc -p tsconfig.test.json` and `pnpm --filter @infra-plane/web typecheck` after `tsc -b`
- [ ] T003 [US1] Confirm `tsc -b` emits the same files under `dist/` as before (no new or changed outputs)

## Phase 2: User Story 2 - The existing test-file errors are fixed (Priority: P1)

- [ ] T004 [US2] Fix every error reported in `packages/*/test/**` per plan.md "Error fixes", including `packages/source-akashic/test/akashic.test.ts:153`
- [ ] T005 [US2] Fix every error reported in `apps/server/test/**`
- [ ] T006 [US2] Fix every error reported in `apps/web/test/**`, including `apps/web/test/citation-freshness.test.tsx:59`
- [ ] T007 [US2] Run `pnpm check` and confirm it passes

## Phase 3: Polish & Cross-Cutting Concerns

- [ ] T008 Prove the check bites: add a deliberate type error to one package test, one server test and one web test in turn, confirm `pnpm check` exits nonzero each time, remove it, and record the three results in the final report (no commit of the errors)

## Dependencies

- Phase 1 then Phase 2: Phase 2's error list comes from Phase 1's configuration.
- Phases 1 to 3 are small and sequential on the same files; they run as one dispatch, a recorded grouping call.
