# Tasks: One contract package: zod schemas and shared error codes

**Input**: `specs/025-contracts/` (spec.md, plan.md)

**Tests**: written first for new behaviour; run red before the change.

## Phase 1: User Story 1 - Every error carries one registry code in one envelope (Priority: P1)

- [x] T001 [US1] Create `packages/contracts` per plan.md "Package layout" with `errors.ts`, its tests, workspace wiring and root `tsconfig.json` reference
- [x] T002 [US1] Search for persisted refusal codes in record schemas and store adapters; stop and report if any exists
- [x] T003 [US1] Rename the gate and Q&A refusal codes to the registry spellings in `packages/core`, deriving their types from `ErrorCode`; update every use and test across the repository
- [x] T004 [US1] Write the failing table-driven envelope test in `apps/server/test`, then add `sendError`, the port-error mapping, `onError` and `notFound`, and convert every error body in `apps/server/src` (auth, CSRF, store guard, agent keys, audited routes, web handler); delete `STATUS_OF` and `QA_STATUS`
- [x] T005 [US1] MCP: `toolError` carries the registry code as structured content; refusals and port errors map to codes
- [ ] T006 [US1] Web: `request` and the stream's error reader read the envelope; code comparisons use the new spellings; tests updated
- [ ] T007 [US1] Update e2e specs and `scripts/demo-*.mjs` that read an error body or code

## Phase 2: User Story 2 - Wire shapes are declared once (Priority: P1)

- [ ] T008 [US2] Add `qa.ts`, `plans.ts`, `inventory.ts`, `audit.ts`, `agent-keys.ts` and `actor.ts` to the contract package with schemas for every API response and stream event, with tests
- [ ] T009 [US2] Core imports the moved enums and shapes from the contract package and re-exports them from its index
- [ ] T010 [US2] API success responses are typed with `satisfies` against the contract types
- [ ] T011 [US2] Web `request` takes a schema and parses; `api.ts` interfaces become inferred types; `qa-stream.ts` imports its event and view types and validates frames; `qa-review.ts`, `qa-freshness.ts` and `qa-session.ts` follow

## Phase 3: User Story 3 - Requests are parsed at the boundary (Priority: P2)

- [ ] T012 [US3] Write failing malformed-input tests per route, then parse every body, parameter and query in `apps/server/src/api` with a contract schema, answering 400 `bad-input`
- [ ] T013 [US3] MCP tool inputs that match an API request import the contract schema

## Phase 4: Polish & Cross-Cutting Concerns

- [ ] T014 Extend `scripts/check-boundaries.mjs` and the `//#boundaries` inputs per plan.md; prove both faults of SC-004 bite (not committed)
- [ ] T015 Amend the two contract documents (FR-015)
- [ ] T016 Run the SC-003 greps and `pnpm check`; list every updated test in the final report

## Dependencies

- Phases run in order. Phase 1 is one dispatch, Phase 2 is one dispatch, Phases 3 and 4 are one dispatch (a recorded grouping call: Phase 4 is small and touches what Phase 3 just touched).
