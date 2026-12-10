# Tasks: Split the server into api, mcp and a composition root

**Input**: `specs/027-server-split/` (spec.md, plan.md)

**Tests**: the existing integration tests are the test. Their assertions do not change.

## Phase 1: User Story 1 - Three packages, one process, same behaviour (Priority: P1)

- [x] T001 [US1] Record the baseline: per-package test counts and a `pnpm check --continue` run
- [x] T002 [US1] Create `apps/api` and `apps/mcp` (manifests, tsconfigs, Vitest configs, root references) and wire them into the workspace
- [x] T003 [US1] `git mv` the API routes, helpers, auth and `errors.ts` into `apps/api`; declare `ApiServices` and `ApiEnv`; export `createApiApp`, `createAuthApp` and the session and error helpers
- [x] T004 [US1] `git mv` the MCP server and tools into `apps/mcp`; declare `McpServices` and `McpEnv`; export `createMcpHandler`
- [x] T005 [US1] Reduce `apps/server/src/app.ts` to composition per plan.md "Handlers"; add the type-level check that `AppServices` satisfies both interfaces; move dependencies between manifests
- [x] T006 [US1] Update the `Dockerfile` copy list, scripts, `docs/deploy.md` and source comments that name moved paths
- [ ] T007 [US1] Run `pnpm check --continue`; confirm test totals equal T001 and that no existing assertion changed

## Phase 2: User Story 2 - The boundaries are enforced (Priority: P1)

- [ ] T008 [US2] Extend `scripts/check-boundaries.mjs` and the `//#boundaries` inputs per plan.md; prove the three faults of SC-003 bite (not committed)

## Phase 3: Polish & Cross-Cutting Concerns

- [ ] T009 Produce the SC-004 evidence: for each moved file, the diff against its old path, classified as import-only or listed with a reason
- [ ] T010 Run `pnpm format` and confirm the tree is unchanged

## Dependencies

- Phases run in order and touch the same files; they run as one dispatch, a recorded grouping call.
