# Feature Specification: Level 3 never stays running

**Feature Branch**: `task-17-level3-settle`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-17, findings F2 and F3 of the TASK-13 refactor triage
(`docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`). It depends on
spec 011 (TASK-16), which adds the stored not-verified reason (`level3Reason`) that this spec's
producers set.

Three gaps keep a citation showing "checking" forever:

1. **Startup sweep age gate.** `recoverQa` (`packages/core/src/app/qa-recover.ts`) skips an
   answer whose level 3 is `running` when it is younger than the judge deadline (45 s). Nothing in
   a fresh process judges it, so it stays `running`. Spec 007's data-model specifies the gap.
2. **Streaming answers keep checking chips.** The sweep turns a `streaming` answer into `failed`
   with `level3: finished`, but its released citations stay `checking`.
3. **Silent judge store failure.** In `packages/core/src/app/qa.ts`, the background judge's
   rejection (a store failure) is swallowed with no log, so the record keeps `running` until the
   next restart and nobody knows why.
4. **Reloaded turns never refresh.** In the web app, a turn loaded from the server while it was
   `streaming`, or with chips `checking`, is shown as stored and never updated
   (`apps/web/app/lib/qa-review.ts`, `qa-session.ts`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A restart settles every open answer (Priority: P1)

The server restarts 10 seconds after an answer started its judge. On start-up the answer's level
3 is closed and its open chips show "not verified: the check was interrupted".

**Independent Test**: seed a `running` answer created 1 s before start-up and a `streaming`
answer with checking citations; run the sweep; both are closed and every checking citation is
`not-verified` with reason `interrupted`.

**Acceptance Scenarios**:

1. **Given** an answer with `level3: running` of any age, **When** the start-up sweep runs,
   **Then** `level3` becomes `deadline`, `finishedAt` is set, and every `checking` citation
   becomes `not-verified` with `level3Reason: "interrupted"`.
2. **Given** an answer still `streaming` with released `checking` citations, **When** the sweep
   runs, **Then** the answer becomes `failed` (as today) and its `checking` citations become
   `not-verified` with reason `interrupted`.
3. **Given** an answer whose level 3 already finished, **Then** the sweep leaves it unchanged.

---

### User Story 2 - A judge store failure is visible (Priority: P2)

The store fails while the judge writes a verdict. The server logs one line naming the answer id
and the error code, and no question, sentence, chunk or credential.

**Independent Test**: a store whose `compareAndSet` fails during judging; the `onJudgeError`
hook receives `{ answerId, code }`; the server's wiring writes one `console.error` line with
those two values only.

**Acceptance Scenarios**:

1. **Given** the judge's record write fails, **Then** `onJudgeError` is called once with the
   answer id and the error's code (`PortError` code, or `"unknown"`).
2. **Given** the server wiring, **Then** the logged line contains the answer id and code and no
   other answer content.

---

### User Story 3 - A reloaded page catches up (Priority: P1)

The operator reloads the conversation page while an answer is still being judged. The chips that
show "checking" update to their final state within a few seconds of the judge finishing, and the
page stops asking the server once every turn is final.

**Independent Test**: with fake timers and a stubbed `getConversation`, `loadHistory` returns a
turn with a checking chip; after the poll interval it refetches; when the server returns the
final turn, polling stops.

**Acceptance Scenarios**:

1. **Given** a loaded turn that is `streaming`, or whose level 3 is `pending` or `running`, or
   that has a `checking` chip, **When** 3 s pass, **Then** the page refetches the conversation.
2. **Given** a refetch returns every turn final, **Then** no further refetch is scheduled.
3. **Given** the page leaves the conversation, **Then** polling for it stops.
4. **Given** 40 refetches without a final state, **Then** polling stops (safety bound, 2 min).

### Edge Cases

- A live turn streamed in this page session is never replaced by a polled copy (the existing
  live-over-past rule in `loadHistory` holds).
- Polling refetches one conversation at a time; a refetch in flight is not doubled.
- Recovery runs before the server accepts requests, in a single server process (spec 007's
  deployment); no other process can be judging the answer.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The start-up sweep MUST settle every answer with `level3: running`, regardless of
  age: `level3: deadline`, `finishedAt` now, and every `checking` citation `not-verified` with
  `level3Reason: "interrupted"`.
- **FR-002**: The start-up sweep MUST settle the `checking` citations of every `streaming`
  answer it fails, the same way.
- **FR-003**: `QaOptions` MUST gain `onJudgeError?: (e: { answerId: string; code: string }) =>
  void`, called once when the background judge rejects. The server MUST wire it to one
  `console.error` line holding only the answer id and the code.
- **FR-004**: The web app MUST refetch a loaded conversation every 3 s while any of its past
  turns is not final (FR-005), stop when all are final, stop when the page leaves the
  conversation, and stop after 40 refetches.
- **FR-005**: A past turn is final when its state is not `streaming`, its level 3 is `finished`
  or `deadline`, and no citation is `checking`. `AnswerView` already carries `level3`; the
  web's turn state MUST keep it so the check can be made.
- **FR-006**: Spec 007's data-model "Start-up sweep" paragraph MUST get a dated amendment note
  stating FR-001 and FR-002 (accepted text unchanged).

### Key Entities

- **AnswerRecord / CitationEntry**: unchanged shape (spec 011 added `level3Reason`).

## Success Criteria *(mandatory)*

- **SC-001**: After any restart, no answer record has `level3: running` and no citation of a
  closed answer is `checking`.
- **SC-002**: A reloaded page shows final chips within one poll interval of the record settling.
- **SC-003**: `pnpm check` and the e2e suite (light and dark) pass.

## Assumptions

- One server process serves a deployment, as spec 007 assumes; the sweep runs before listening.
- The judge deadline constant stays in core; the sweep no longer reads it.
