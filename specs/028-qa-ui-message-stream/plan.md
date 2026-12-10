# Implementation Plan: The Q&A endpoint emits the UI message stream protocol

**Branch**: `claude/project-thread-o9bi5v` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/028-qa-ui-message-stream/spec.md`

## Summary

Add the chunk schemas to the contract package. Write an emitter in `apps/api` that turns the
core's Q&A events into UI message stream chunks and use it in the Q&A route. Adapt the web's
stream parser to the new frames, leaving its reducer and the screen alone. Prove the stream
against the AI SDK's own reader.

## Technical Context

**Language/Version**: TypeScript 7, Node 26, Hono 5

**Primary Dependencies**: `ai` (the AI SDK), exact version, as a devDependency of `apps/api` for
the reader test. Take the newest stable release the workspace's pnpm release-age policy accepts;
do not add an exclusion.

**Testing**: Vitest per package; Playwright e2e in CI

**Constraints**: semantics, screen, MCP output and stored records unchanged; the core does not
import the AI SDK

**Scale/Scope**: one emitter module, one route, one contract module, one web parser, their tests,
one contract document

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. No site-specific or personal data**: PASS. Error text is a registry code and message.
- **II. Ports and adapters**: PASS. The protocol is a presentation detail of the API app; the
  core's events are unchanged and the core gains no dependency (FR-004).
- **III. Gate every write at the tool**: PASS. The `qa.ask` audit entry is unchanged.
- **IV. Cite or abstain**: PASS. Sentences, citations, verdicts and abstentions carry the same
  fields; only their envelope changes.
- **V. Vertical slices, done in full**: PASS. API, client, tests and contract document together.
- **ADRs**: implements ADR-0018. ADR-0006 and ADR-0010 hold.

Post-design re-check: PASS.

## Design

### First: read the installed protocol

Install `ai` and read its types for the UI message chunk union (the type and schema the SDK
uses to validate chunks), the `data-*` chunk fields (`id`, `data`, `transient`), `start`,
`finish`, `error`, and the function that reads a chunk stream into UI messages. Use those names
in the tests. If a field in spec.md FR-002 does not exist in the installed version (for example
`messageMetadata` on `finish`), use the nearest documented chunk (`message-metadata`) and report
it.

### Contracts (`packages/contracts/src/qa.ts`)

- `qaMessageMetadataSchema`: `{ conversationId?: string, turn?: number, cutOff?: boolean }`
  (all optional because metadata arrives in two chunks and is merged).
- Data payloads: `sourcesEventDataSchema`, `sentenceViewSchema`, `abstainEventDataSchema` (they
  exist).
- `qaStreamChunkSchema`: a discriminated union on `type` of exactly the chunks FR-002 lists:
  `start`, `data-sources`, `data-sentence`, `data-abstain`, `error`, `finish`.
- `QaDataParts`: the type map `{ sources: …, sentence: …, abstain: … }` and a matching object of
  schemas, shaped so TASK-36 can pass it to the SDK's typed `UIMessage` generics and data-part
  schema option. Zod only; no SDK import here.
- Helpers `formatStreamError(code, message)` and `parseStreamError(text)` for the
  `<code>: <message>` convention; `parseStreamError` falls back to `internal` when the code is
  not in the registry.
- Remove `qaStreamEventSchema` and the per-event `*EventDataSchema` exports that nothing uses
  after this change. The core's `QaEvent` type is the core's own contract with its surfaces and
  stays; if it is currently an alias of the removed wire type, give the core its own declaration
  with identical shape so `Qa.run` does not change.

### Emitter (`apps/api/src/api/qa-stream.ts`)

A small stateful translator, created per turn:

```ts
export const createQaStreamEmitter = () => ({
  /** Chunks to write for one core event, in order. */
  chunksFor(event: QaEvent): QaStreamChunk[] { … },
  /** The closing chunk. */
  finish(cutOff: boolean): QaStreamChunk { … },
});
```

- It remembers each sentence view it has sent, keyed by index. On `verdict` it updates the
  matching citation (by handle, in that sentence) and returns the sentence's chunk again. A
  verdict for a sentence it has not seen, or after a retracting abstention, returns nothing.
- It is pure apart from that memory: no I/O, no timers. Unit-test it directly.
- The route keeps its structure: `audited`, claim first, `streamSSE`, the chained `send`, the
  heartbeat, `await result.level3`, then the finish. `send` writes each chunk as
  `stream.writeSSE({ data: JSON.stringify(chunk) })` with no `event` name. After the finish
  chunk it writes `data: [DONE]`. Set the `x-vercel-ai-ui-message-stream: v1` header on the
  response. Check what `streamSSE` already sets (content type, cache control) and keep those.
- Do not use the SDK's server helpers unless hand-writing the frames cannot satisfy the reader
  test; if you do, `ai` becomes a runtime dependency of `apps/api` only, and you report why.

### Web (`apps/web/app/lib/qa-stream.ts`)

- The frame parser reads `data:` lines without event names. `[DONE]` ends the stream. Each JSON
  payload is validated with `qaStreamChunkSchema`; a failure or unknown type is dropped.
- A thin adapter turns chunks back into the events the existing reducer consumes, so the reducer
  and `TurnState` are untouched: `start` to `turn`; `data-sources` to `sources`; a first
  `data-sentence` for an id to `sentence`; a repeated one to a `verdict` per citation whose
  level 3 changed; `data-abstain` to `abstain`; `error` to `error` via `parseStreamError`;
  `finish` to `done`.
  If replacing a sentence wholesale in the reducer is simpler and yields identical turn states,
  that is acceptable; say which you chose.
- Send `accept: text/event-stream` as today. The request body is unchanged.

### Tests

- `packages/contracts/test`: chunk schema accepts one recorded example per chunk type and
  rejects malformed ones; the error-text helpers round-trip.
- `apps/api/test` (unit, no adapters): the emitter's mapping for every event, the verdict
  re-send, verdict after retract, unknown sentence.
- `apps/server/test` (composed app, where the fakes live): the SDK reader test of FR-008 for the
  three turns of SC-002; header and `[DONE]` assertions; the existing `qa-api.test.ts`,
  `response-contracts.test.ts` and lifecycle tests updated to read the new frames with their
  assertions kept. Put a small shared frame reader in `apps/server/test/qa-support.ts`.
  `ai` is a devDependency of whichever package holds the reader test.
- `apps/web/test`: stream fixtures are rebuilt in the new format through one helper; every
  assertion stays.
- Boundary check: forbid `ai` and `@ai-sdk/*` in `packages/core` and `packages/contracts`;
  prove it bites.

### Documents

Amend `specs/007-cited-qa/contracts/qa-surfaces.md`: an amendment note and the new stream table.
Update comments in `apps/api/src/api/qa.ts` and `apps/web/app/lib/qa-stream.ts`.

## Out of scope

- `useChat`, AI Elements, any change to the chat screen (TASK-36).
- Text chunks, tool chunks, source chunks, stream resumption.
- The MCP surface.
