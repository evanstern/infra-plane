# Feature Specification: Q&A stream lifecycle — heartbeat, shutdown waits for judges, client abort

**Feature Branch**: `task-20-qa-stream-lifecycle`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-20, findings F6, F7 and F29 of the TASK-13 refactor triage
(`docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`).

1. **F6.** `POST /api/qa/turns` (`apps/server/src/api/qa.ts`) streams server-sent events with no
   heartbeat. The level-3 judge can keep the stream quiet for up to 45 s, and a proxy may close an
   idle connection. The inventory stream already sends a comment heartbeat every 15 s
   (`apps/server/src/api/inventory.ts`, `HEARTBEAT_MS`).
2. **F7.** Shutdown (`apps/server/src/index.ts`) waits on `gate.idle()` only. Background judges
   still writing verdicts when the store closes fail, and leave `level3: running` for the next
   start. `qa.idle()` exists (`packages/core/src/app/qa.ts`) but nothing calls it.
3. **F29.** Nothing tests a client that disconnects mid-answer. The route's comment says the turn
   runs to its end; no test proves it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A quiet stream stays open (Priority: P1)

The operator asks a question behind a proxy that closes idle connections after 30 s. While the
judge works, the server sends a heartbeat comment every 15 s, so the connection stays open until
the `done` event.

**Acceptance Scenarios**:

1. **Given** a Q&A stream that has sent no event for 15 s, **Then** the server writes the comment
   line `: heartbeat` followed by a blank line.
2. **Given** the stream ends (`done` sent) or the client aborts, **Then** the heartbeat stops.
3. **Given** heartbeats and events, **Then** they never interleave inside one event (all writes go
   through the stream's single write chain).

---

### User Story 2 - Shutdown lets judges finish (Priority: P1)

The server receives SIGTERM while a judge is still checking citations. It waits for gate applies
and Q&A background work together, up to the existing 10 s grace, and only then closes the store.

**Acceptance Scenarios**:

1. **Given** a running judge that finishes within the grace, **When** shutdown runs, **Then** the
   store closes after the judge's last write.
2. **Given** a judge still running when the grace passes, **Then** the store closes at the grace
   (the start-up sweep of spec 012 settles it next time).

---

### User Story 3 - A client that leaves does not lose the turn (Priority: P1)

The operator closes the tab mid-answer. The turn still completes, is recorded, and is audited
once.

**Acceptance Scenarios**:

1. **Given** a client aborts the stream after the first `sentence` event, **Then** the answer
   record reaches `answered`, its level 3 ends (`finished` or `deadline`), the conversation's
   running turn is cleared, and exactly one `qa.ask` audit entry exists.
2. **Given** the abort, **Then** the server writes nothing more to the closed stream and raises no
   unhandled error.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The Q&A turn stream MUST write `: heartbeat\n\n` every `HEARTBEAT_MS` (15 s) through
  its existing write chain, and MUST stop when the turn's stream ends or the client aborts.
- **FR-002**: `HEARTBEAT_MS` MUST have one definition shared by the inventory and Q&A streams.
- **FR-003**: Shutdown MUST wait for `Promise.all([gate.idle(), qa.idle()])` raced against the
  grace period before closing the store. The Q&A service's `idle` MUST be reachable from
  `index.ts` without building a second Q&A service.
- **FR-004**: A test MUST abort a Q&A stream after its first `sentence` event and assert the
  outcomes in US3.
- **FR-005**: Tests MUST cover the heartbeat (written while quiet; stopped after end) and the
  shutdown wait (a pure helper is acceptable; see plan.md).

## Success Criteria *(mandatory)*

- **SC-001**: `pnpm check` and the e2e suite (light and dark) pass.
- **SC-002**: The three card acceptance criteria are each backed by a test.

## Assumptions

- The heartbeat interval stays a constant (15 s), not configuration.
- The 10 s shutdown grace is unchanged.
