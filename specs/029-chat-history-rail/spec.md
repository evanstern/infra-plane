# Feature Specification: Chat screen on useChat and AI Elements, History rail layout

**Feature Branch**: `claude/project-thread-o9bi5v`
**Created**: 2026-12-10
**Status**: Draft
**Board task**: TASK-36
**Input**: ADR-0018 (chat client on AI SDK UI), ADR-0019 (AI Elements patterns), the layout
decision `docs/decisions/task-36-chat-layout.md` (Option C, History rail), spec 028 (the wire
format), spec 019 (accessibility fixes), spec 007 (cited Q&A).

## Summary

Rebuild the Ask screen. The client state moves from the hand-written parser, reducer and session
store to the AI SDK's `useChat` with a transport pointed at `POST /api/qa/turns`. The screen is
composed from AI Elements patterns copied into `packages/ui` and restyled to Signal, in the
History rail layout the operator chose. The server does not change.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ask and read a cited answer, on the new client (Priority: P1)

An operator asks a question and watches the answer arrive sentence by sentence with citation
chips whose verdicts settle. Everything the current screen does, the new one does.

**Why this priority**: it is the product's main surface; a regression here is the worst outcome.

**Independent Test**: the existing conversation and history tests pass against the rebuilt
screen with every assertion kept; the e2e walk passes with `e2e/qa.spec.ts` unchanged.

**Acceptance Scenarios**:

1. **Given** a signed-in operator on `/ask`, **When** they submit a question, **Then** the turn
   appears, the address becomes `/ask/<conversation id>` once the server has claimed the turn,
   and the answer keeps streaming across that navigation without a second request.
2. **Given** a streaming answer, **When** a verdict arrives for a sentence already shown,
   **Then** that sentence's chip changes state in place and nothing else moves.
3. **Given** an abstention, a retraction, a cut-off answer, a stream error or a stream that
   ends without `finish`, **Then** the screen shows the same wording, roles and `data-slot`
   markers as today.
4. **Given** a refusal before the stream starts (for example `turn-running`, `turn-limit`,
   `bad-input`), **Then** the same refusal text is shown, with the "New conversation" link where
   it is shown today, and no turn is added.
5. **Given** `/ask/<id>` opened fresh, **Then** earlier turns load from the server as today,
   including the loading and error lines and the refresh of answers that were not final.

### User Story 2 - The History rail layout (Priority: P1)

The screen has the three regions of the decision record: shell, rail, conversation with a
docked prompt.

**Independent Test**: component tests for the rail and the answer footer; a screenshot check of
the built app at wide and narrow widths in both themes.

**Acceptance Scenarios**:

1. **Given** a signed-in operator with past conversations, **When** they open `/ask` or
   `/ask/<id>`, **Then** the rail lists the most recent conversations (first page of the list
   API), newest first, each as a link showing its first question, its age and its turn count,
   with the current one marked by `aria-current="page"`, and ends with an "All conversations"
   link to `/conversations`.
2. **Given** the rail, **When** the operator activates "New conversation", **Then** they land
   on `/ask` with an empty conversation.
3. **Given** a turn that has just been claimed in a new conversation, **Then** the rail shows
   that conversation without a page reload.
4. **Given** a viewport narrower than the medium breakpoint, **Then** the rail is hidden behind
   a labelled button; opening it shows the same list in a dialog that traps focus, closes on
   Escape and returns focus to the button.
5. **Given** an answer with citations, **Then** under it one line names the sources it cites,
   and a row of pills counts its citations by state (supported, unsupported, checking, stale,
   not verified), each pill with icon and label, counts updating as verdicts settle. A state
   with a count of zero shows no pill.
6. **Given** the list API fails, **Then** the rail shows a short error line and the
   conversation still works.

### User Story 3 - Built from shared patterns (Priority: P2)

The chat is composed from AI Elements patterns that live in `packages/ui`, so the next chat
surface reuses them.

**Independent Test**: the patterns have their own tests in `packages/ui`; `pnpm tokens` and the
boundary check pass.

**Acceptance Scenarios**:

1. **Given** `packages/ui`, **Then** it holds the Conversation, Message and Prompt Input
   patterns (Radix variant), taking their colours from the existing tokens, with no colour
   literal.
2. **Given** a citation, **Then** it is rendered by the existing `ds/citation-chip.tsx`,
   unchanged in behaviour (spec 019 FR-001 to FR-003).
3. **Given** the web app, **Then** `apps/web/app/lib/qa-stream.ts` no longer exists and nothing
   parses SSE by hand.

### Edge Cases

- The operator leaves `/ask/<id>` while an answer streams and comes back: the turn is still
  there and still updating (as today, within one page session).
- Two conversations stream at once in one page session: each keeps its own turns.
- A reload during a stream: history load shows the stored turn; a non-final answer is refreshed
  as today.
- A `data-sentence` re-sent with nothing changed causes no visible change and no announcement.
- An `error` chunk whose code is not one of the two stream codes reads as `internal`.
- Signed out: `/ask` shows the sign-in card as today; the rail makes no request.
- The Conversation scroll area follows the stream only while the operator is at the bottom; a
  "scroll to bottom" button appears otherwise.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The Ask screen MUST use `useChat` (AI SDK UI) with a transport to
  `POST /api/qa/turns`. The request body stays `{ question, conversationId? }` and the CSRF
  header stays as today. The message type MUST be typed from `packages/contracts`
  (`QaDataParts`, `qaMessageMetadataSchema`), and incoming data parts and metadata MUST be
  validated with the contract schemas.
- **FR-002**: `apps/web/app/lib/qa-stream.ts` (parser, reducer, fetch) MUST be removed. No other
  module may parse the stream by hand. `qa-session.ts` is removed or reduced to what `useChat`
  does not give (keeping a chat alive across the `/ask` to `/ask/<id>` navigation, history).
- **FR-003**: Every behaviour of the current screen listed in User Story 1 MUST be kept, with
  the same visible text, ARIA roles and `data-slot` / `data-state` / `data-status` markers, so
  `e2e/qa.spec.ts` passes unchanged.
- **FR-004**: The layout MUST follow `docs/decisions/task-36-chat-layout.md` and
  `docs/design/chat/round-1/option-c.html`, subject to the record's "Resolved" and
  "Orchestrator's calls" sections, which win where they differ from the page.
- **FR-005**: The rail MUST read the existing conversation list API (first page only) and MUST
  NOT replace `/conversations`.
- **FR-006**: The sources line and count pills MUST be computed in the client from the answer's
  citations and sources; no API or contract change.
- **FR-007**: Conversation, Message and Prompt Input MUST be AI Elements patterns (Radix
  variant) placed in `packages/ui`, restyled only through existing tokens. Inline citation is
  the existing chip (ADR-0019 item 2).
- **FR-008**: Accessibility: spec 019 holds in full. In addition the rail is a `nav` landmark
  with a label; the narrow-screen rail is a modal dialog; the answer container is not a live
  region; focus is visible everywhere; nothing relies on colour alone.
- **FR-009**: `@ai-sdk/react` (and `ai`) are exact-version runtime dependencies of `apps/web`
  only, at the version line of the `ai` already pinned in `apps/server`. The boundary check
  keeps `ai` and `@ai-sdk/*` out of the core and the contracts, and MUST also keep them out of
  `packages/ui` (the patterns are presentational and take props).
- **FR-010**: Server rendering MUST work as today: `/ask` renders on the server without a
  hydration mismatch (the gallery's check for hydration errors is the model).
- **FR-011**: The design-system gallery (`/design`) MUST gain a section showing the chat
  patterns with fixture data in the answered and streaming states.

### Key Entities

- **Chat message**: a `UIMessage` whose metadata is `{ conversationId, turn, cutOff }` and whose
  data parts are `sources`, `sentence` (id `s<index>`) and `abstain`.
- **Turn view**: what one question-and-answer pair shows; derived from a user message and the
  assistant message after it, or from a stored answer in history.

## Success Criteria *(mandatory)*

- **SC-001**: `pnpm check` and the `e2e` job pass in CI with `e2e/qa.spec.ts` unchanged.
- **SC-002**: `qa-conversation.test.tsx` and `qa-history.test.tsx` keep every assertion.
  The parser and reducer tests in `qa-stream.test.ts` are re-expressed, case for case, against
  whatever now maps messages to turn views; a case with no equivalent is listed with the reason.
- **SC-003**: New tests cover the rail (list, current marker, new conversation, error, narrow
  dialog), the sources line and the count pills.
- **SC-004**: Screenshots of the built app (not the mock-up) at 1440 and 390 px, light and
  dark, answered state, are attached to the PR discussion by the orchestrator and match the
  chosen option's layout.
- **SC-005**: No hand-written SSE parsing remains in `apps/web`.

## Assumptions

- The server, the contracts and the wire format are as spec 028 left them. If the client needs
  a contract change, the implementer stops and reports.
- A page session is one browser tab until reload, as today.
