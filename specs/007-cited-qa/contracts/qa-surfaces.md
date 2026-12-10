# Contract: Q&A surfaces (HTTP API and MCP tools)

**Spec**: FR-001, FR-002, FR-021, FR-030, FR-031 | **Research**: R8, R9

Both surfaces call the same application operations in `packages/core/src/app/qa.ts`. Both
require sign-in or an agent key, and both write one audit entry per question.

## HTTP API (operator session)

### `POST /api/qa/turns` → `text/event-stream`

Request body:

```json
{
  "question": "string, 1–2000 characters",
  "conversationId": "urn:infra-plane:conversation:<uuid> | null"
}
```

Refusals (JSON error envelope, before the stream starts). The body is `{ "error": { "code",
"message", "details"? } }`; the code is from the registry (`packages/contracts`, ADR-0021) and
the status is the registry's status for it:

| Status | Code                                    | When                                                          |
| ------ | --------------------------------------- | ------------------------------------------------------------- |
| 400    | `bad-input`                             | Question empty or too long, or the body does not match the request schema (`details.issues` lists paths and messages) |
| 403    | `forbidden`                             | The conversation belongs to another actor                     |
| 404    | `not-found`                             | Unknown conversation                                          |
| 409    | `turn-limit`, `turn-running`            | The conversation reached its turn limit, or a turn is running |
| 503    | `store-unavailable`                     | Record store unavailable (slice 1 rule: no service)           |

> **Amended 2026-12-10 by spec 028 (TASK-35, ADR-0018):** the response body is the AI SDK UI
> message stream protocol, version 1, not named server-sent events. Every frame is a `data:` line
> with no event name, holding one JSON chunk; the last frame is `data: [DONE]`; the response carries
> the header `x-vercel-ai-ui-message-stream: v1`. Refusals before the stream, the audit entry, the
> heartbeat comment line (`: heartbeat`, which a reader ignores) and the order of the turn are
> unchanged. The core's events and the MCP tools are unchanged; the table of events below is the
> core's vocabulary, and the next table is how each is sent. Everywhere the text below says "event",
> read the chunk in that table.
>
> | Core event | Chunk sent |
> | ---------- | ---------- |
> | `turn`     | `{ "type": "start", "messageId": <answerId>, "messageMetadata": { "conversationId", "turn" } }` |
> | `sources`  | `{ "type": "data-sources", "id": "sources", "data": <sources data> }` |
> | `sentence` | `{ "type": "data-sentence", "id": "s<index>", "data": <sentence view> }` |
> | `verdict`  | the `data-sentence` chunk of that sentence again, same `id`, with that citation's `level3` and `level3Reason` filled in; a client replaces the earlier part. Not sent for a retracted turn. |
> | `abstain`  | `{ "type": "data-abstain", "id": "abstain", "data": <abstain data> }` |
> | `error`    | `{ "type": "error", "errorText": "<code>: <message>" }`, a registry code (`model-unavailable` or `internal`) and its message |
> | `done`     | `{ "type": "finish", "messageMetadata": { "cutOff" } }`, the last chunk, then `data: [DONE]` |
>
> No `text-*`, `source-*`, `tool-*` or `reasoning-*` chunk is sent: sentences are the unit and
> citations ride the data parts (ADR-0010). The chunk schemas are in `packages/contracts`
> (`qaStreamChunkSchema`, `qaMessageMetadataSchema`, `qaDataPartSchemas`).

Events, in order (the core's vocabulary):

| Event      | Data                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| `turn`     | `{ answerId, conversationId, turn }`                                                                    |
| `sources`  | `{ searched: string[], timedOut: string[], failed: string[] }`                                          |
| `sentence` | `{ index, text, citations: CitationView[], uncited: boolean }` — once per released sentence             |
| `abstain`  | `{ reason: "no-hits" \| "no-support" \| "all-citations-failed" \| "uncited" \| "sources-down", searched: string[], retract: boolean }` |
| `error`    | `{ code: "model-unavailable" \| "internal", message }`                                                  |
| `verdict`  | `{ handle, sentenceIndex, level3: "supported" \| "unsupported" \| "not-verified" }`                     |
| `done`     | `{ answerId, cutOff }` — after level 3 ends or its deadline passes; `cutOff` is true when the model stopped at the length limit (FR-033) |

> **Amended 2026-12-10 by spec 016 (TASK-22):** the `sentence` event also carries `heading:
> boolean`. `text` may contain the rendered markdown subset (bold, inline code, list markers,
> link text).

`CitationView`:

```json
{
  "handle": "S3",
  "source": "akashic",
  "title": "string",
  "snippet": "string",
  "ref": { "locator": "string", "version": "string", "url": "string | null" },
  "updatedAt": "ISO-8601",
  "kind": "document | live",
  "level1": "pass",
  "level2": "pass | fail | n/a",
  "level3": "checking | unsupported"
}
```

A citation that fails level 1 never appears in a `sentence` event. A citation that fails level 2
is shown with `level3: "unsupported"` at release and is never sent to the judge; every other
citation starts at `checking`.

> **Amended 2026-12-10 by spec 011 (TASK-16):** the `verdict` event data gains `reason`: `"parse" | "call-failed" | "deadline" | "missing-chunk" | "stopped" | "interrupted" | null`,
> non-null when `level3` is `not-verified`. `CitationView` gains `level3Reason` with the same values,
> `null` unless `level3` is `not-verified`. Citations read from records written before this change
> carry `level3Reason: null`.

**Late abstention:** `abstain` may arrive after `sentence` events, with `retract: true`, when the
finished answer has no citation that passed levels 1 and 2 (research R6). The client then removes
every sentence of that turn and shows the abstention. No `verdict` events follow a retracted
answer. `GET` responses show the abstention for a retracted turn, never its sentences.

The `turn` event is sent first, because the turn is claimed and its answer record created before
the stream starts (data model, "Claiming a turn").

### `GET /api/qa/conversations?cursor=` → `{ items, nextCursor }`, newest started first

Any signed-in operator reads every conversation, agents' included. Pages hold 50 items;
`nextCursor` is null on the last page. Each item:

```json
{
  "conversationId": "urn:infra-plane:conversation:<uuid>",
  "actor": "the slice-1 Actor that started it",
  "started": "ISO-8601",
  "lastTurnAt": "ISO-8601",
  "turnCount": 2,
  "firstQuestion": "string, at most 200 characters",
  "running": false
}
```

### `GET /api/qa/conversations/:id` → the conversation and its turns, in turn order

The summary fields above, plus `turns: AnswerView[]`. 404 for an unknown or malformed id.
`AnswerView` holds `answerId`, `conversationId`, `turn`, `actor`, `asked`, `question`, `state`,
`sources: { searched, timedOut, failed }`, `sentences: [{ index, text, uncited, citations:
CitationView[] }]`, `retracted`, `abstain: { reason, searched } | null`, `level3` and
`finishedAt`. Each citation shows its final level-3 result. A turn that is `retracted` or
`abstained` returns `sentences: []` and its `abstain`; the withdrawn text is never returned. A
turn still `streaming` is returned as stored at that moment. Freshness is not included; the hover
card loads it lazily (below). Both routes are audited as `qa.list_conversations` and
`qa.get_conversation`.

### `GET /api/qa/answers/:id/freshness` → current version per cited ref

`[{ handle, source, state, cited, current: CurrentVersion, versionBasis }]`, where `state` is
`"fresh" | "stale" | "unknown" | "as-of"`. The hover card calls this lazily.

- Only handles cited in the answer's sentences are checked.
- Live items get `as-of` without any `currentVersion` call.
- A source without the `currentVersion` capability gives `unknown` with reason "unsupported".
- A source that is unconfigured, throws, or misses its deadline gives `unknown` with reason "unreachable".
- Visibility is the review rule: an operator reads the freshness of any answer, an agent only of answers under its own key, every other actor is refused (403). Unknown id: 404.

## MCP tools (agent key)

| Tool                 | Input                           | Result                                                                                                                                                            |
| -------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ask_question`       | `{ question, conversationId? }` | Waits for the answer to finish and levels 1–2, and returns answer text with `[Sn]` markers (or the abstention), citations, `answerId`, `conversationId`, sources searched and timed out. Level 3 is `checking`. |
| `get_answer`         | `{ answerId }`                  | The `AnswerView` of the answer, including final level-3 results; refused for another key's answer. A retracted or abstained turn has no sentences.                |
| `list_conversations` | `{ cursor? }`                   | `{ items, nextCursor }` of the calling key's conversations only, same items as the HTTP list.                                                                     |
| `get_conversation`   | `{ conversationId }`            | The summary and all turns as `AnswerView`s; refused for another actor's conversation.                                                                             |

> **Amended 2026-12-10 by spec 017 (TASK-27):** a fifth tool, `get_answer_freshness`
> `{ answerId }`, returns `{ items: FreshnessEntry[] }`, the same entries as the freshness route;
> it is read-only, audited with the answer id, and refused for another key's answer (forbidden) or
> an unknown id (not found). The `ask_question` citations are `CitationView`s, built by the same
> `citationView` as the SSE stream and the review API.

Every tool is registered through `registerAuditedTool`. Refusals use `ToolRefusal` with the same
registry codes as the HTTP refusals; the tool error's text stays readable and its structured
content is `{ error: { code, message } }`.

> **Amended 2026-12-10 by spec 025 (TASK-32):** every error body is the envelope above, with
> kebab-case registry codes in place of the earlier snake_case ones (`turn_limit` is
> `turn-limit`, `turn_running` is `turn-running`, `not_found` is `not-found`, `bad_input` is
> `bad-input`); a malformed request is `bad-input` with status 400. The stream's `error` event
> and its two codes are unchanged. The request body is parsed with the contract package's
> `askRequestSchema`, which `ask_question` also uses.
