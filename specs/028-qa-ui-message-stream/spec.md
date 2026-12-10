# Feature Specification: The Q&A endpoint emits the UI message stream protocol

**Feature Branch**: `claude/project-thread-o9bi5v` (runbook OC-1)

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-35 and ADR-0018. `POST /api/qa/turns` answers with a server-sent-event
stream in a format of its own: named events `turn`, `sources`, `sentence`, `abstain`, `error`,
`verdict` and `done`. ADR-0018 moves the wire format to the AI SDK's UI message stream protocol,
so that the chat screen can be rebuilt on `useChat` (TASK-36). This task changes the wire format
and nothing else: the endpoint's semantics, the chat screen's look and behaviour, the MCP
surface and the stored records stay as they are.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The stream is a valid UI message stream (Priority: P1)

A client built on the AI SDK reads the answer stream without a custom parser.

**Why this priority**: it is the point of the task and what TASK-36 depends on.

**Independent Test**: the response of a real turn through the composed app is fed to the AI
SDK's own stream reader with typed data-part schemas; it yields one assistant message whose
metadata and data parts carry the whole turn.

**Acceptance Scenarios**:

1. **Given** an accepted question, **When** the stream opens, **Then** the response has content
   type `text/event-stream` and the header `x-vercel-ai-ui-message-stream: v1`, every frame is a
   `data:` line holding one JSON chunk, and the stream ends with `data: [DONE]`.
2. **Given** an answered turn, **When** the stream is read by the AI SDK's reader, **Then** the
   resulting message has id equal to the answer id, metadata holding the conversation id, the
   turn number and `cutOff`, one `data-sources` part, and one `data-sentence` part per sentence
   in order.
3. **Given** a citation whose level-3 verdict arrives after its sentence, **When** the verdict is
   sent, **Then** the same `data-sentence` part is sent again with the same id and the
   citation's level 3 and reason filled in, and the reader's message shows one part for that
   sentence, updated in place.
4. **Given** a turn that abstains, **When** the stream is read, **Then** the message has a
   `data-abstain` part with the reason, the searched sources and the retract flag.
5. **Given** the model fails mid-answer, **When** the stream is read, **Then** an `error` chunk
   arrives whose text is `<code>: <message>` with a registry code, and the stream still ends
   cleanly.

---

### User Story 2 - The chat screen is unchanged (Priority: P1)

An operator asks a question. The screen behaves exactly as before: sentences appear one by one,
chips move from checking to their verdict, an abstention retracts, a cut-off answer says so, an
interrupted stream settles as before.

**Independent Test**: the web's conversation tests pass with their assertions unchanged, fed by
the new wire format; the Q&A e2e specs pass unchanged in CI.

**Acceptance Scenarios**:

1. **Given** the new stream, **When** the web client reads it, **Then** it produces the same
   sequence of turn states the old stream produced for the same turn.
2. **Given** a chunk that fails its contract schema or has an unknown type, **When** the web
   client reads it, **Then** the chunk is dropped and the rest of the stream is processed.
3. **Given** a refusal before the stream starts (`bad-input`, `forbidden`, `not-found`,
   `turn-limit`, `turn-running`), **When** the client receives it, **Then** it is the JSON error
   envelope with its status, exactly as today.

---

### User Story 3 - The stream's lifecycle is unchanged (Priority: P1)

The behaviours of spec 014 hold on the new format.

**Acceptance Scenarios**:

1. **Given** a quiet stream, **When** the heartbeat interval passes, **Then** an SSE comment line
   is written, and neither the AI SDK's reader nor the web client treats it as a chunk.
2. **Given** a client that disconnects, **When** the turn continues, **Then** it runs to its end
   and its record is complete, as today.
3. **Given** shutdown during a turn, **When** the server drains, **Then** it waits for the judge
   as today.
4. **Given** level 3 ends or its deadline passes, **When** the stream finishes, **Then** the
   `finish` chunk is the last chunk before `[DONE]` and carries `cutOff`.

### Edge Cases

- A retracting abstention arrives after sentences were sent. The sentence parts already sent
  stay in the message; the `data-abstain` part's `retract: true` tells the client to hide them,
  as the `abstain` event does today.
- A verdict for a sentence in a retracted turn is not sent, as today.
- The MCP `ask_question` tool's output is unchanged (spec 017).
- Stored answer records are unchanged; the review API and freshness API are unchanged.
- The request body stays `{ question, conversationId? }`.
- An `error` chunk's text never contains site data (ADR-0002); it is a registry code and that
  code's fixed message, or the message the old `error` event carried.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `POST /api/qa/turns` MUST answer an accepted turn with the UI message stream
  protocol, version 1: SSE frames with no event name, one JSON chunk per `data:` line, a final
  `data: [DONE]`, and the header `x-vercel-ai-ui-message-stream: v1`.
- **FR-002**: The chunks MUST follow this mapping from the core's events:

  | Core event | Chunk                                                                                   |
  | ---------- | --------------------------------------------------------------------------------------- |
  | `turn`     | `start` with `messageId` = answer id and `messageMetadata` `{ conversationId, turn }`   |
  | `sources`  | `data-sources`, id `sources`, data = the event's data                                   |
  | `sentence` | `data-sentence`, id `s<index>`, data = the sentence view                                |
  | `verdict`  | the `data-sentence` chunk for that sentence again, same id, with that citation's `level3` and `level3Reason` updated |
  | `abstain`  | `data-abstain`, id `abstain`, data = the event's data                                   |
  | `error`    | `error` with `errorText` = `<code>: <message>`                                          |
  | `done`     | `finish` with `messageMetadata` `{ cutOff }`                                            |

- **FR-003**: No `text-*`, `source-*`, `tool-*` or `reasoning-*` chunk is sent (runbook OC-4,
  ADR-0010: sentences are the unit, citations ride data parts).
- **FR-004**: The emitter MUST live in `apps/api`. The core's events and `Qa.run` contract MUST
  NOT change. `packages/core` MUST NOT import the AI SDK; the boundary check forbids `ai` and
  `@ai-sdk/*` there and in `packages/contracts`.
- **FR-005**: `packages/contracts` MUST export zod schemas for the message metadata, for each
  data part's payload and for the chunk union this endpoint emits, and a typed description of
  the data parts that an AI SDK client can use. The old named-event schemas are removed once
  nothing reads them.
- **FR-006**: The web client MUST read the new format and produce the same turn states as
  before. `useChat` is NOT introduced in this task. The hand-written reducer stays; the parser is
  adapted to the new frames.
- **FR-007**: Refusals before the stream starts, the audit entry for `qa.ask`, the heartbeat,
  the chained in-order writes, the behaviour on client disconnect and the wait for level 3
  before finishing MUST be unchanged.
- **FR-008**: A test MUST feed the real response of the composed app to the AI SDK's own
  UI-message-stream reader and assert the resulting message (User Story 1). The AI SDK is a
  development dependency for that test; it is not a runtime dependency of the API unless the
  emitter needs it.
- **FR-009**: `specs/007-cited-qa/contracts/qa-surfaces.md` MUST be amended with the new wire
  format.

### Key Entities

- **Chunk**: one JSON object in the UI message stream.
- **Data part**: a `data-<name>` chunk with an id and a payload; a later chunk with the same
  type and id replaces the earlier one in the client's message.

## Success Criteria *(mandatory)*

- **SC-001**: `pnpm check` and the `e2e` job pass in CI with the e2e specs unchanged.
- **SC-002**: The AI SDK reader test passes for an answered turn with a late verdict, an
  abstained turn, and a turn whose model fails.
- **SC-003**: The web conversation tests keep every assertion; only the fixtures that build a
  stream change format (the final report lists them).
- **SC-004**: The spec 014 lifecycle tests (heartbeat, drain, client abort, cut-off) pass with
  their assertions unchanged apart from the frame format they read.
- **SC-005**: The MCP Q&A tests pass untouched.

## Assumptions

- The protocol is as documented at <https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol> on
  2026-12-10 and as typed in the installed `ai` package; where the two differ, the installed
  package's types win and the difference is reported.
- The only client of this endpoint is this repository's web app.
