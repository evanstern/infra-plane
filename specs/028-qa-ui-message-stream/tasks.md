# Tasks: The Q&A endpoint emits the UI message stream protocol

**Input**: `specs/028-qa-ui-message-stream/` (spec.md, plan.md)

**Tests**: written first; run red before the change.

## Phase 1: User Story 1 - The stream is a valid UI message stream (Priority: P1)

- [ ] T001 [US1] Add `ai` as an exact devDependency where the reader test lives; read the installed chunk types and reader API; record any difference from spec.md FR-002
- [ ] T002 [US1] Contract package: chunk schemas, message metadata, `QaDataParts`, the error-text helpers, with tests
- [ ] T003 [US1] Emitter unit tests (red), then `apps/api/src/api/qa-stream.ts`
- [ ] T004 [US1] SDK reader test against the composed app for an answered turn with a late verdict, an abstained turn and a failing model (red), then switch the Q&A route to the emitter with the header and `[DONE]`

## Phase 2: User Story 2 - The chat screen is unchanged (Priority: P1)

- [ ] T005 [US2] Rebuild the web stream fixtures in the new format through one helper (tests red), then adapt the web parser per plan.md; every assertion kept
- [ ] T006 [US2] Remove the old named-event wire schemas that nothing reads; keep the core's `QaEvent` shape unchanged

## Phase 3: User Story 3 - The stream's lifecycle is unchanged (Priority: P1)

- [ ] T007 [US3] Update the server's Q&A API, response-contract and lifecycle tests to read the new frames, assertions kept; confirm heartbeat comments are ignored by the SDK reader and the web parser

## Phase 4: Polish & Cross-Cutting Concerns

- [ ] T008 Boundary check forbids `ai` and `@ai-sdk/*` in the core and the contract package; prove it bites (not committed)
- [ ] T009 Amend `specs/007-cited-qa/contracts/qa-surfaces.md`; update source comments
- [ ] T010 Run `pnpm check --continue` and `pnpm format`; confirm the MCP Q&A tests are untouched; list every changed fixture and test

## Dependencies

- Phases run in order. Phases 1 to 4 are one dispatch, a recorded grouping call: the wire format changes on both ends at once and the tree is not green in between.
