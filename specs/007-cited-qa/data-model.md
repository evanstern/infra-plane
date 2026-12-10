# Data model: Cited Q&A over knowledge sources

**Spec**: Key Entities, FR-019–FR-029 | **Research**: R5, R8, R10

Two new record types. Both need transactions and conditional writes, and both must share one
owning store, because a turn is claimed in one transaction across them. `startup-checks.ts`
gains that rule, as it already has for `plan`, `approval` and `target-counter`.

## Stored: `conversation` record (new type)

The turn counter and owner of one conversation. It holds no question or answer content.
Id: `urn:infra-plane:conversation:<uuidv7>`.

| Field                  | Type             | Notes                                                       |
| ---------------------- | ---------------- | ----------------------------------------------------------- |
| `id`, `version`, `createdAt` | as every `StoredRecord` |                                                   |
| `actorKey`             | string           | `actorKeyOf(actor)` from slice 1; a top-level string so `query` can filter on it |
| `actor`                | slice-1 `Actor`  |                                                             |
| `lastTurn`             | integer ≥ 0      | Highest turn number claimed                                 |
| `lastHandle`           | integer ≥ 0      | Highest handle number used; next handle is `S<lastHandle+1>` |
| `runningAnswerId`      | string or null   | Non-null while a turn streams; a second turn is refused (409) |
| `firstQuestion`        | string           | For the conversation list; truncated to 200 characters      |
| `lastTurnAt`           | time             | For ordering the list                                       |

The spec's Key Entities line ("not a separate record type") is amended by this plan: the
conversation needs a counter record to reserve turn numbers safely. Its content still lives only
in answer records.

## Stored: `answer` record (new type, ADR-0011)

One record per turn. Id: `urn:infra-plane:answer:<uuidv7>`. Schema version 1.

> Amended 2026-12-10 by spec 018 (TASK-23): answer records are parsed on read, so schema defaults
> fill fields an older record lacks. The schema version stays 1. Start-up recovery skips a record
> that fails the schema and counts it.

| Field             | Type                                 | Notes                                                                 |
| ----------------- | ------------------------------------ | --------------------------------------------------------------------- |
| `id`, `version`, `createdAt` | as every `StoredRecord`   | `version` bumps on each state change                                  |
| `schema`          | `1`                                  |                                                                       |
| `conversationId`  | string                               | Top-level, for `query` filtering                                      |
| `turn`            | integer ≥ 1                          | Top-level, for `query` filtering                                      |
| `actorKey`        | string                               | Top-level, for `query` filtering                                      |
| `actor`           | slice-1 `Actor`                      |                                                                       |
| `question`        | string                               | Stored as typed (spec edge case)                                      |
| `state`           | `streaming` \| `answered` \| `abstained` \| `model-unavailable` \| `failed` |                                 |
| `sources`         | `{ routed[], timedOut[], failed[] }` | Source names                                                          |
| `handles`         | `HandleEntry[]`                      | Every handle supplied in this turn, new and carried                   |
| `sentences`       | `SentenceEntry[]`                    | Released sentences, in order                                          |
| `retracted`       | boolean                              | True when a late abstention withdrew released sentences (R6)          |
| `abstainReason`   | as the `abstain` event, or null      |                                                                       |
| `level3`          | `pending` \| `running` \| `finished` \| `deadline` |                                         |
| `finishedAt`      | time or null                         | When level 3 ended                                                    |

`HandleEntry`:

| Field       | Type                 | Notes                                                                |
| ----------- | -------------------- | -------------------------------------------------------------------- |
| `handle`    | `S<n>`               | Unique in the conversation, never reused (FR-019, SC-007)            |
| `source`    | string               | Source name                                                          |
| `itemId`    | string               | The source's item id                                                 |
| `ref`       | `SourceRef`          | Locator, version at fetch, URL                                       |
| `updatedAt` | time                 |                                                                      |
| `kind`      | `document` \| `live` |                                                                      |
| `title`     | string               |                                                                      |
| `chunkText` | string or null       | Kept only when cited in this turn or an earlier one (FR-010, FR-028) |
| `carried`   | boolean              | True when first supplied in an earlier turn                          |

`SentenceEntry`: `index`, `text` (valid `[Sn]` markers kept), `uncited`, `droppedMarkers`
(count of level-1 failures), `citations: CitationEntry[]`.

> **Amended 2026-12-10 by spec 016 (TASK-22):** `SentenceEntry` gains `heading: boolean`
> (default false). A heading entry has no citations, is never uncited, and has its markers
> stripped.

`CitationEntry`: `handle`, `level1: "pass"`, `level2: "pass" | "fail" | "n/a"`,
`level3: "checking" | "supported" | "unsupported" | "not-verified"`.

> **Amended 2026-12-10 by spec 011 (TASK-16):** `CitationEntry` gains `level3Reason: "parse" | "call-failed" | "deadline" | "missing-chunk" | "stopped" | "interrupted" | null`.
> It is required in the type; the schema defaults a missing value to `null`. Invariant: the reason is
> non-null only when `level3` is `not-verified`, and every new write of a `not-verified` citation
> sets a non-null reason. Records written before this change may hold a `not-verified` citation with
> no reason.

> **Amended 2026-12-10 by spec 015 (TASK-21):** the `answer` record carries `cutOff: boolean` (FR-033), true when the model's stream ended with
> `stopReason: "length"`. It is recorded on every path that follows a completed stream: `answered`,
> and `abstained` for early and late `no-support`, `uncited` and `all-citations-failed`; the `done`
> event reports the record's value. A stream that fails (`model-unavailable`, `failed`) has no stop
> reason, so `cutOff` stays `false` there.

> **Amended 2026-12-10 by spec 021 (TASK-24):** the `answer` record carries
> `budgetSkipped: { source, itemId, kind }[]`, default `[]`: one entry per item with at least one
> chunk the turn budget skipped, in rank order. Up to 4 chunk slots are reserved for live-state
> chunks (FR-013). `ANSWER_SCHEMA_VERSION` stays 1; a record without the field reads as `[]`.

When `retracted` is true, `sentences` is kept as released, so the record shows what the operator
briefly saw. Surfaces show the abstention, not the sentences.

### Claiming a turn (R8)

One `transact` call:

1. Read the conversation record, or create it for a new question (turn 1).
2. Refuse when the actor key differs (403), `runningAnswerId` is set (409), or `lastTurn` equals
   the limit (409).
3. Write the answer record with `state: streaming`, `level3: pending` and
   `turn = lastTurn + 1`.
4. Compare-and-set the conversation: `lastTurn + 1`, `runningAnswerId`, `lastTurnAt`.

Two follow-ups sent at once cannot both claim turn N: one compare-and-set fails, and that request
is refused with 409.

### Lifecycle

```text
claim ──▶ answer{streaming, level3: pending}
   │  stream ends ─────────────▶ answer{answered | abstained | model-unavailable | failed,
   │                                    level3: running (answered) or finished (others)}
   │                              conversation{runningAnswerId: null, lastHandle: n}
   │  level 3 ends ────────────▶ answer{level3: finished}
   └  level-3 deadline passes ─▶ answer{level3: deadline, open citations → not-verified}
```

**Start-up sweep:** on start-up, an answer still `streaming` becomes `failed`, and its
conversation's `runningAnswerId` is cleared. An answer with `level3: running` older than the
judge deadline becomes `deadline`. This follows slice 1's restart rule: record the outcome as
known, never retry.

> **Amended 2026-12-10 by spec 012 (TASK-17):** the sweep settles every running level 3 regardless of age, and settles the checking citations of streaming answers it fails; open citations become not-verified with reason interrupted (spec 011).

### Next-turn rules (R8)

- New handle numbers continue from the conversation's `lastHandle`.
- The next turn carries every handle cited in any earlier turn that was not retracted, with its
  stored `chunkText`.
- Carried chunks are supplied first and count against the 16-chunk turn budget. When carried
  chunks alone reach 12, the oldest carried chunks are dropped from the prompt (their handles
  stay reserved and are never reused), so at least 4 slots remain for new chunks.

### Queries

- Conversation list for an operator: `query("conversation", { where: { actorKey } })`, newest
  first. Agents see only their own key's conversations.
- A conversation's turns: `query("answer", { where: { conversationId } })`, sorted by `turn`.

## Stored: audit entries

Unchanged schema from slice 1. New tool and action names: `qa.ask`, `qa.get_answer`,
`qa.list_conversations`, `qa.get_conversation`.

Audit entries record the arguments of every tool call, as slice 1 does, so the `qa.ask` entry
includes the question text. Constitution principle III requires the arguments ("every tool call
… with the caller's key, the arguments"). The cost: audit entries are append-only and
hash-chained, so a secret typed into a question can never be removed from the audit log. Slice
1's `redact.ts` masks secret-named argument keys only, not free text. Redaction of question text
stays out of scope (spec assumptions); the operator docs warn against typing secrets.

## Not stored

- Search hits and fetched items: process memory only, 10-minute cache (R10).
- Uncited chunk text.
- Prompts and raw model replies.
