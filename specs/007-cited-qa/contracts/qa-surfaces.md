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

Refusals (plain JSON, before the stream starts):

| Status | When                                                          |
| ------ | ------------------------------------------------------------- |
| 400    | Question empty or too long                                    |
| 403    | The conversation belongs to another actor                     |
| 404    | Unknown conversation                                          |
| 409    | The conversation reached its turn limit, or a turn is running |
| 503    | Record store unavailable (slice 1 rule: no service)           |

Events, in order:

| Event      | Data                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| `turn`     | `{ answerId, conversationId, turn }`                                                                    |
| `sources`  | `{ searched: string[], timedOut: string[], failed: string[] }`                                          |
| `sentence` | `{ index, text, citations: CitationView[], uncited: boolean }` — once per released sentence             |
| `abstain`  | `{ reason: "no-hits" \| "no-support" \| "all-citations-failed" \| "uncited" \| "sources-down", searched: string[], retract: boolean }` |
| `error`    | `{ code: "model-unavailable" \| "internal", message }`                                                  |
| `verdict`  | `{ handle, sentenceIndex, level3: "supported" \| "unsupported" \| "not-verified" }`                     |
| `done`     | `{ answerId }` — after level 3 ends or its deadline passes                                              |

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

**Late abstention:** `abstain` may arrive after `sentence` events, with `retract: true`, when the
finished answer has no citation that passed levels 1 and 2 (research R6). The client then removes
every sentence of that turn and shows the abstention. No `verdict` events follow a retracted
answer. `GET` responses show the abstention for a retracted turn, never its sentences.

The `turn` event is sent first, because the turn is claimed and its answer record created before
the stream starts (data model, "Claiming a turn").

### `GET /api/qa/conversations?cursor=` → list, newest first

Each item: `conversationId`, actor, started, last turn time, turn count, first question.

### `GET /api/qa/conversations/:id` → the conversation's answer records, in turn order

### `GET /api/qa/answers/:id/freshness` → current version per cited ref

`[{ handle, source, state, cited, current: CurrentVersion, versionBasis }]`, where `state` is
`"fresh" | "stale" | "unknown" | "as-of"`. The hover card calls this lazily.

- Only handles cited in the answer's sentences are checked.
- Live items get `as-of` without any `currentVersion` call.
- A source without the `currentVersion` capability gives `unknown` with reason "unsupported".
- A source that is unconfigured, throws, or misses its deadline gives `unknown` with reason "unreachable".
- The route answers 403 for another actor and 404 for an unknown id.

## MCP tools (agent key)

| Tool                 | Input                           | Result                                                                                                                                                            |
| -------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ask_question`       | `{ question, conversationId? }` | Waits for the answer to finish and levels 1–2, and returns answer text with `[Sn]` markers (or the abstention), citations, `answerId`, `conversationId`, sources searched and timed out. Level 3 is `checking`. |
| `get_answer`         | `{ answerId }`                  | The stored answer record, including final level-3 results.                                                                                                        |
| `list_conversations` | `{ cursor? }`                   | The calling key's conversations only.                                                                                                                             |
| `get_conversation`   | `{ conversationId }`            | All turns; refused for another actor's conversation.                                                                                                              |

Every tool is registered through `registerAuditedTool`. Refusals use `ToolRefusal` with the same
reasons as the HTTP refusals.
