# Feature Specification: The LLM and context-source contracts catch up with the code

**Feature Branch**: `task-21-contract-catch-up`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-21, findings F8 and F9 of the TASK-13 refactor triage
(`docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`). It builds on
spec 011 (TASK-16), which mapped `finish_reason: max_tokens` to a length stop and noted the
empty-reply rule.

1. **F8, documents.** `specs/007-cited-qa/contracts/llm-provider-port.md` and research R1 still
   describe `stream` as `AsyncIterable<string>` that ends only at `[DONE]`, and say a stream
   without `[DONE]` is `Invalid`. The code returns `AsyncGenerator<string, LlmStreamEnd>` with a
   `stopReason`, and accepts a stream that sent a finish reason but no `[DONE]` (a real gateway
   does this).
2. **F8, suite.** The LLM contract suite (`packages/core/test/contract/llm-provider.contract.ts`)
   checks neither `stopReason` nor the finish-without-`[DONE]` rule, so an adapter can break them
   unnoticed.
3. **F8, cutOff.** `cutOff` (spec 007 FR-033) is recorded only on the answered path
   (`packages/core/src/app/qa.ts`). A cut-off reply that ends in a late abstention loses it.
4. **F9.** The context-source suite's `withDeadline` maps any rejection to `"timeout"`, so an
   adapter that rejects instead of stalling passes the slow-source tests.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The LLM contract states what adapters must do (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the contract document, **Then** it shows
   `stream(req): AsyncGenerator<string, LlmStreamEnd, void>`, defines `LlmStreamEnd.stopReason`
   (`"stop" | "length" | "other"`) and its mapping from provider finish reasons, and states the
   end-of-stream rule: a stream ends normally at the provider's end signal or after a finish
   reason; it is `Invalid` only when it ends with neither.
2. **Given** research R1, **Then** a dated note says the same.

---

### User Story 2 - The LLM suite enforces it (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the normal request, **Then** the stream's return value has `stopReason: "stop"`.
2. **Given** a request the harness arranges to stop at the length limit, **Then**
   `stopReason: "length"`.
3. **Given** a request whose stream sends a finish reason and then closes without the end signal,
   **Then** the stream ends normally with the full text.
4. **Given** the truncated request (no finish reason, no end signal), **Then** `Invalid`, as today.
5. Every adapter that runs the suite (`llm-fake`, `llm-openai`) provides the new harness requests
   and passes.

---

### User Story 3 - A cut-off answer says so even when it abstains (Priority: P2)

**Acceptance Scenarios**:

1. **Given** the model stops at the length limit and the turn then abstains late (no passing
   citation), **Then** the answer record and the `done` event carry `cutOff: true`.
2. **Given** the stream fails (model unavailable, error), **Then** `cutOff` stays `false`: a failed
   stream has no stop reason. The data-model note states this.

---

### User Story 4 - The source suite catches a rejecting adapter (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an adapter whose slow mode rejects instead of stalling, **Then** the slow-source
   tests fail.
2. **Given** the existing adapters (`source-fake`, `source-hypervisor`, `source-akashic`),
   **Then** they still pass; any that rejects in slow mode is fixed in its harness or adapter.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `contracts/llm-provider-port.md` and research R1 MUST get dated amendment notes
  covering US1 (accepted text is not rewritten).
- **FR-002**: `LlmContractHarness.requests` MUST gain `lengthCut` and `finishedWithoutDone`; the
  suite MUST assert US2 scenarios 1 to 3 using the generator's return value.
- **FR-003**: The early and late abstention paths in `qa.ts` MUST record `cutOff` when the stream
  ended with `stopReason: "length"`; the failure paths keep `false`.
- **FR-004**: The source suite's `withDeadline` MUST return `"timeout"` only when the deadline
  fires; a rejection MUST surface as a failure of the slow-source tests (for example by returning
  a distinct `"rejected"` value the tests reject, or by rethrowing).
- **FR-005**: `specs/007-cited-qa/data-model.md` MUST get a dated note on `cutOff` (US3).

## Success Criteria *(mandatory)*

- **SC-001**: A deliberately broken harness (a stream that ignores the finish reason, or a source
  that rejects when slow) fails the suites; recorded in the final report, not committed.
- **SC-002**: `pnpm check` passes.

## Assumptions

- No production behaviour changes except FR-003.
