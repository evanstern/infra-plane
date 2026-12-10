# Tasks: Q&A config and wiring hardening

**Input**: `specs/022-qa-config-hardening/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator.

## Phase 1: Auth errors and probes in the adapters (US1)

- [ ] T001 [US1] Add failing tests: the OpenAI adapter maps 401 and 403 to `Forbidden` without retry, other statuses stay `Unreachable`; its `probe` hits `GET /models` and maps 200, 401 and 500
- [ ] T002 [US1] Implement the OpenAI changes per plan.md; T001 passes
- [ ] T003 [US1] Add failing tests with a local HTTP stub answering 401 and 403: the Akashic adapter maps a refused token to `Forbidden` (no auth-flow loop); its `probe` calls `list_repos`; a turn with a refused Akashic lists it under failed sources and continues
- [ ] T004 [US1] Implement the Akashic changes per plan.md; T003 passes
- [ ] T005 [US1] Add a failing core test: a `Forbidden` model call ends `model-unavailable` with the credentials message; implement it in `qa.ts`

## Phase 2: Server — config, wiring, readiness (US2, US3)

- [ ] T006 [US3] Add failing config tests for the three refusals; implement them in `config.ts`
- [ ] T007 [US3] Make the factories required and return probes from `buildQaPorts`; update wiring tests
- [ ] T008 [US2] Add failing `/readyz` tests: status codes, the four check words, `not-configured`, the 30 s cache, single-flight on a cold cache, the hang deadline, no session needed, no URL in the body
- [ ] T009 [US2] Implement `/readyz` per plan.md; reserve the path in `web.ts` and `dev.ts`; T008 passes

## Phase 3: Docs and gates (US4)

- [ ] T010 [US4] Update `docs/deploy.md` and `deploy/compose.yaml` per plan.md
- [ ] T011 Add the dated notes to the spec 007 contracts
- [ ] T012 Run `pnpm check`, `bash scripts/check-compose.sh` and `bash scripts/check-denylist.sh`
- [ ] T013 E2E in light and dark against a fresh demo stack (orchestrator)
- [ ] T014 `/readyz` against the real-services overlay reports `ok` for both, check words only (orchestrator)

## Dependencies

- Phase 1 before Phase 2: the wiring uses the adapters' probes.
- Two dispatches: phase 1, then phases 2 and 3 (recorded grouping).
