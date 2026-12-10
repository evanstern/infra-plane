# Feature Specification: Core Q&A robustness — stream cleanup, schema on read, judge writes, paging

**Feature Branch**: `task-23-core-qa-robustness`

**Created**: 2026-12-10

**Status**: Draft

**Input**: TASK-23. Findings F12, F13, F23, F26a and F26b of the TASK-13 refactor triage
(`docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md`). Runbook
`docs/design/qa-debt-sweep-2026-12-10-runbook.md`, Lane 3.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The model stream is closed on every exit (Priority: P1)

The answer loop calls `chunks.return()` only on the no-support path. A throw while sentences
are released leaves the provider's HTTP stream open (F12).

**Independent Test**: a scripted model stream that records whether `return()` ran.

**Acceptance Scenarios**:

1. **Given** the model says `NO_SUPPORTED_ANSWER` mid-stream, **Then** the generator is returned
   once and the turn abstains as today.
2. **Given** code in the loop throws after the stream started (for example `release` or the
   splitter), **Then** the generator is returned once and the turn ends `failed` as today.
3. **Given** the stream ends on its own, **Then** `return()` is not called again.
4. **Given** `return()` itself throws, **Then** the turn's outcome is unchanged.

### User Story 2 - Answer records are parsed on read (Priority: P1)

`answerRecordSchema` is never parsed at runtime, so defaults such as `cutOff: false` never apply;
`qa-review.ts` works around it with `a.cutOff === true` (F13).

**Acceptance Scenarios**:

1. **Given** a stored answer written before `cutOff`, `heading` and `level3Reason` existed,
   **When** any Q&A module reads it, **Then** it reads with `cutOff: false`, `heading: false` and
   `level3Reason: null`.
2. **Given** a record that `run()` wrote, **When** it is parsed, **Then** it equals the stored
   record (the schema drops no field).
3. **Given** a stored record that fails the schema, **When** a single-record or list read meets
   it (review, freshness, earlier turns, judge), **Then** the read throws an error naming the
   record id.
4. **Given** the workaround in `qa-review.ts`, **Then** it is gone.
5. **Given** start-up recovery meets a record that fails the schema, **Then** it skips that
   record, counts it in a new `invalid` field of its result, and recovers the rest. The server's
   start-up log line reports the count. Recovery must never stop the server from starting.

### User Story 3 - Judge writes keep other writers' fields and use the injected clock (Priority: P2)

On a version conflict the judge re-writes its whole stale copy, and it times the deadline with
`Date.now()` beside the injected clock (F23).

**Acceptance Scenarios**:

1. **Given** another writer changes a field the judge does not own (for example `state`) between
   two verdict writes, **When** the judge's write conflicts and retries, **Then** the stored
   record keeps the other writer's change and gains the verdict.
2. **Given** an injected clock, **Then** `judgeAnswer` reads time only from it when it decides
   `finished` against `deadline`. The timer itself stays a real `setTimeout`. With a frozen
   clock the tie-break never fires and the race result stands; the judge tests' clock is real
   time (`() => new Date()`), so their behaviour does not change.

### User Story 4 - Lint-clean files and one paging helper (Priority: P3)

Biome `useOptionalChain` warnings in `qa-recover.ts`; the answer paging loop is written three
times (F26a, F26b).

**Acceptance Scenarios**:

1. **Given** `pnpm lint`, **Then** no warning names a Q&A file in `packages/core/src/app`.
2. **Given** `qa.ts`, `qa-review.ts` and `qa-recover.ts`, **Then** they page answers through one
   shared helper.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The answer loop MUST return the generator on every exit that leaves it unfinished,
  once, and MUST ignore an error from `return()`.
- **FR-002**: Every read of an answer record from the store in `packages/core/src/app/qa*.ts`
  MUST go through `parseAnswerRecord` in `packages/core/src/domain/answer.ts`, which applies the
  schema's defaults.
- **FR-003**: `ANSWER_SCHEMA_VERSION` stays 1. Fields added since version 1 carry schema defaults,
  and spec 007's data model gets a dated note saying records are parsed on read.
- **FR-004**: The judge's `write` MUST re-read the stored record on a conflict and apply its
  mutation to that record.
- **FR-005**: `judgeAnswer` MUST use `deps.clock` for its deadline decision.
- **FR-006**: One `pageAll` helper MUST serve answer paging in the three Q&A modules.
- **FR-007**: Recovery MUST skip and count records that fail the schema (US2.5).

## Success Criteria *(mandatory)*

- **SC-001**: Tests cover the mid-stream stop and a throw (FR-001).
- **SC-002**: Tests cover an old record's defaults, a round-trip, and a parse failure.
- **SC-003**: A test covers a conflicting writer's field surviving a judge retry.
- **SC-004**: `pnpm check` passes; `pnpm lint` shows no warning in the Q&A files.

## Assumptions

- Zod strips unknown keys on parse. The round-trip test (US2.2) guards against a field missing
  from the schema.
- Other modules' paging loops (`audit-service.ts`, `gate.ts`, `agent-keys.ts`) are out of scope.
