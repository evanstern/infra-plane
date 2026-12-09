# Data model: Cited Q&A over knowledge sources

**Spec**: Key Entities, FR-019–FR-029 | **Research**: R5, R8, R10

## Stored: `answer` record (new record type, ADR-0011)

One record per turn. Id: `urn:infra-plane:answer:<uuidv7>`. Schema version 1.

| Field                        | Type                                                         | Notes                                                          |
| ---------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- |
| `id`, `version`, `createdAt` | as every `StoredRecord`                                      | `version` is bumped by the level-3 update                      |
| `schema`                     | `1`                                                          |                                                                |
| `conversationId`             | `urn:infra-plane:conversation:<uuid>`                        | An id namespace only; no record of that type exists (R8)       |
| `turn`                       | integer ≥ 1                                                  | Unique within a conversation, enforced by compare-and-set (R8) |
| `actor`                      | slice-1 `Actor`                                              | Operator subject or agent key id                               |
| `question`                   | string                                                       | Stored as typed (spec edge case)                               |
| `sources`                    | `{ routed[], timedOut[], failed[] }`                         | Source names                                                   |
| `handles`                    | `HandleEntry[]`                                              | Every handle supplied in this turn, new and carried            |
| `sentences`                  | `SentenceEntry[]`                                            | The released answer, in order                                  |
| `outcome`                    | `answered` \| `abstained` \| `model-unavailable` \| `failed` |                                                                |
| `abstainReason`              | as the `abstain` event, or null                              |                                                                |
| `level3`                     | `running` \| `finished` \| `deadline`                        |                                                                |
| `finishedAt`                 | time or null                                                 | When level 3 ended                                             |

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

`SentenceEntry`:

| Field       | Type              | Notes                                                       |
| ----------- | ----------------- | ----------------------------------------------------------- |
| `index`     | integer           |                                                             |
| `text`      | string            | With valid `[Sn]` markers kept; failed level-1 markers gone |
| `uncited`   | boolean           |                                                             |
| `citations` | `CitationEntry[]` |                                                             |

`CitationEntry`: `handle`, `level1: "pass"`, `level2: "pass" | "fail" | "n/a"`,
`level3: "checking" | "supported" | "unsupported" | "not-verified"`. Level-1 failures are not
stored as citations; they are counted in `droppedMarkers` on the sentence.

### Lifecycle

```text
(turn starts) ──▶ streaming ──put──▶ answer{level3: running}
                                      │
                    level 3 finishes ─┤─ compareAndSet ─▶ answer{level3: finished}
                    deadline passes  ─┘─ compareAndSet ─▶ answer{level3: deadline,
                                                           open citations → not-verified}
```

A server restart while level 3 runs leaves `level3: running`. On start-up, records older than
the judge deadline in that state move to `deadline` (same rule as slice 1's restart handling).

### Next-turn rules (R8)

- New handle numbers start at the highest handle number in the conversation plus one.
- The next turn carries every handle with at least one citation that passed level 1 in any
  earlier turn, with its stored `chunkText`.
- Writing turn N first reads turn N−1 and fails with a conflict if turn N already exists.

## Stored: audit entries

Unchanged schema from slice 1. New tool and action names: `qa.ask`, `qa.get_answer`,
`qa.list_conversations`, `qa.get_conversation`. Arguments are recorded as slice 1 records them;
the question text is included.

## Not stored

- Search hits and fetched items: process memory only, 10-minute cache (R10).
- Uncited chunk text.
- Prompts and raw model replies.
