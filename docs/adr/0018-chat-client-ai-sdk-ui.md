---

number: 0018
title: Chat client on AI SDK UI and the UI message stream protocol
date: 2026-12-10
status: Proposed
tags: [architecture, web, qa]
---

# ADR-0018: Chat client on AI SDK UI and the UI message stream protocol

## Context

The web app reads the Q&A stream with a hand-written parser, reducer and fetch call
(`apps/web/app/lib/qa-stream.ts`). The operator proposed basing the chatbot on AI SDK UI.

AI SDK UI is the client half of the AI SDK. In React it is the `useChat` hook, which owns the
message list, the request status, `stop()` and `regenerate()`. It reads a server-sent-event
stream, the UI message stream protocol, through a transport. The hook runs in the browser and
takes a URL, so it works under React Router. The protocol is documented for custom backends:
JSON chunks over SSE, a `data: [DONE]` terminator and the header
`x-vercel-ai-ui-message-stream: v1`. The server does not need the AI SDK to call the model.

The protocol carries `data-*` chunks with an application-defined payload, and a data part sent
again with the same id replaces the earlier one. That fits a level-3 verdict arriving after its
sentence (ADR-0010). Its built-in `source-url` and `source-document` parts carry only a URL or
a title, so they cannot carry a handle, a version, three validation levels and a staleness
check.

## Decision

1. The web app uses `useChat` with a transport pointed at the API. The hand-written parser,
   reducer and fetch call in `qa-stream.ts` are removed.
2. `POST /api/qa/turns` keeps its semantics (specs/007-cited-qa/contracts/qa-surfaces.md) and
   changes its wire format. The API emits the UI message stream protocol; the emitter lives in
   the API app, outside the core. The core keeps producing its own domain events.

   | Today's event | UI message stream chunk                                                                   |
   | ------------- | ----------------------------------------------------------------------------------------- |
   | `turn`        | `start` with `messageId` set to the answer id; conversation and turn in `messageMetadata` |
   | `sources`     | `data-sources`                                                                            |
   | `sentence`    | `data-sentence`, with the sentence index as its id                                        |
   | `verdict`     | the same `data-sentence` id, sent again with the citation's level 3 filled in             |
   | `abstain`     | `data-abstain`                                                                            |
   | `error`       | `error`, whose text carries a shared error code (ADR-0021)                                |
   | `done`        | `finish`, with `cutOff` in `messageMetadata`                                              |

3. Citations ride data parts, not the SDK's source parts. Whether answer prose also travels as
   `text-*` chunks is left to the spec; levels 1 and 2 run before a sentence is displayed, so
   the sentence is the natural unit.
4. The AI SDK is a dependency of the web app and, for stream helpers only, of the API app. Its
   model-calling half (`streamText` and the provider packages) is not adopted.
   `scripts/check-boundaries.mjs` gains `ai` and `@ai-sdk/*` as forbidden imports for the core.
5. ADR-0006 and ADR-0010 stand unchanged.

## Consequences

- The chat client gets status handling, stop and regenerate without hand-written code.
- The MCP surface (spec 017, one citation view for the UI and MCP) does not use this protocol.
  Both surfaces are fed from the same core events, so the protocol stays a presentation detail
  of the web API.
- Stream error text is masked by default in the SDK's helpers. The emitter must send the shared
  code on purpose.
- The Q&A tests around the parser and reducer are rewritten against the new format. The
  stream-lifecycle behaviour from spec 014 (heartbeat, drain, cut-off) must be re-proved.
- The wire format changes, so the web app and the API change together in one release.

## References

- ADR-0006 (LLM provider port), ADR-0010 (citation strategy), ADR-0021 (contracts and error
  codes).
- `docs/decisions/task-30-chat-stack-and-monorepo.md`, decision D1 and Q2.
- AI SDK UI stream protocol: <https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol>.
- specs/007-cited-qa, specs/014-qa-stream-lifecycle, specs/017-mcp-parity.
