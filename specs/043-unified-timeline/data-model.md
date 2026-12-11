# Data model: Unified change timeline

No new record type. These are read models.

## TimelineEvent

| Field     | Type                                            | Notes                                                    |
| --------- | ----------------------------------------------- | -------------------------------------------------------- |
| `id`      | string                                          | Derived from the source record; stable across reads      |
| `at`      | ISO 8601 string                                 | When it happened (audit `at`; backup `at`)               |
| `kind`    | `TimelineKind`                                  | See below                                                |
| `actor`   | `Actor` (contracts `actorSchema`)               | Backup runs use `{ kind: "system" }`                     |
| `via`     | `"assistant"` or null                           | From the audit entry's optional `via`                    |
| `summary` | string, one line, ≤ 160 chars                   | Built from redacted fields only                          |
| `entity`  | `EntityKey` or null                             | `vm:<int>`, `node:<name>`, `service:<name>`              |
| `outcome` | `"ok"`, `"failed"`, `"running"`, `"unknown"`, null | Only on `change.applied` and `backup.run`             |
| `link`    | string or null                                  | App path: `/plans/<id>`, `/backups/<key>`, `/agent-keys` |
| `source`  | string                                          | `audit`, or the backup source's configured name          |

`TimelineKind` = `plan.proposed` | `plan.approved` | `plan.rejected` | `change.applied` |
`backup.run` | `restore-proof.recorded` | `agent-key.created` | `agent-key.revoked`. The kind list
is a zod enum in contracts; a later slice appends to it.

Summaries (examples, placeholders): "Proposed reboot of vm-example-01", "Approved plan: reboot
vm-example-01", "Applied snapshot on vm-example-01: failed", "Backup of service:db: ok",
"Recorded restore proof for vm:101", "Created agent key ci-bot". Plan summaries take the action
from the audit entry's args or target; the VM name may fall back to `vm:<vmid>`.

## TimelineQuery

| Field    | Type                       | Validation                                           |
| -------- | -------------------------- | ---------------------------------------------------- |
| `from`   | ISO date-time, optional    | Must parse; `from` ≤ `to`                            |
| `to`     | ISO date-time, optional    | Must parse                                           |
| `entity` | `EntityKey`, optional      | Must match the key grammar                           |
| `kind`   | one or more kinds, optional| Each must be a known kind                            |
| `actor`  | actor key string, optional | Matches `actorKeyOf` (the audit `actorKey` field)    |
| `limit`  | int 1–200, default 50      |                                                      |
| `cursor` | opaque string, optional    | Must decode; else `timeline.invalid_cursor`          |

## TimelinePage

| Field          | Type                | Notes                                  |
| -------------- | ------------------- | -------------------------------------- |
| `events`       | `TimelineEvent[]`   | Newest first                           |
| `nextCursor`   | string or null      |                                        |
| `unreachable`  | `string[]`          | Names of sources that could not be read |

## EventSource (core, internal)

```text
name: string
kinds: readonly TimelineKind[]        // the service skips a source whose kinds miss the filter
list(query: { from?, to?, entity?, kinds?, actor?, before?: {at, id}, limit }): Promise<TimelineEvent[]>
```

A source that throws is reported in `unreachable` and contributes no events to that page.
