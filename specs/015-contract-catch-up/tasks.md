# Tasks: The LLM and context-source contracts catch up with the code

**Input**: `specs/015-contract-catch-up/` (spec.md, plan.md)

**Tests**: the suites are the tests; new assertions run red against a deliberately broken harness before being trusted.

## Phase 1: Contract suites (US2, US4)

- [x] T001 [US2] Add `lengthCut` and `finishedWithoutDone` to `LlmContractHarness` and the stopReason / finish-without-end assertions in `packages/core/test/contract/llm-provider.contract.ts`
- [x] T002 [US2] Provide the new requests in `packages/llm-openai/test/contract.test.ts` (fixtures) and `packages/llm-fake/test/contract.test.ts`; both pass
- [x] T003 [US4] Make `withDeadline` distinguish rejection from timeout in `packages/core/test/contract/context-source.contract.ts`; run the three source adapters and fix any harness whose slow mode rejects
- [x] T004 Prove the suites bite: temporarily break one LLM harness (ignore the finish reason) and one source harness (reject when slow), confirm failures, revert (record in the report; no commit)

## Phase 2: cutOff on abstention (US3)

- [x] T005 [US3] Add a failing test: a length-stopped answer that abstains late records `cutOff: true` on the record and the `done` event, in `packages/core/test/qa-abstain.test.ts`
- [x] T006 [US3] Carry `cutOff` into the abstention paths in `packages/core/src/app/qa.ts`; test passes

## Phase 3: Documents and polish (US1)

- [ ] T007 [US1] Append the dated notes from plan.md to `specs/007-cited-qa/contracts/llm-provider-port.md`, `research.md` (R1) and `data-model.md` (cutOff)
- [ ] T008 Run `pnpm check` and `bash scripts/check-denylist.sh`

## Dependencies

- Phases 1 to 3 run as one dispatch (recorded grouping: tests and documents, one small code change).
- No e2e: the change touches no `apps/` file.
