# Data model: Service pages and the coverage matrix

## CatalogEntry (port and wire)

| Field         | Type                                                                              |
| ------------- | --------------------------------------------------------------------------------- |
| `name`        | `[a-z0-9][a-z0-9-]{0,62}`, the key                                                 |
| `displayName` | string or null                                                                    |
| `purpose`     | string, ≤ 500 chars                                                               |
| `placement`   | `{ stack: "<host>/<stack>" } \| { host: string } \| { vmid: number } \| null`     |
| `docs`        | `{ title: string, ref: string }[]` (URL or `akashic:<id>`), ≤ 20                  |
| `backup`      | `{ expected: "subject", subject: SubjectKey } \| { expected: "none", reason } \| null` |
| `notes`       | string, ≤ 2000 chars                                                              |
| `version`     | integer ≥ 1                                                                       |
| `updatedAt`   | ISO                                                                               |
| `updatedBy`   | actor key or null                                                                 |
| `sourceId`    | the adapter's id for the entry (Akashic entry id), read-only                      |

## ServiceCatalogPort

```text
name, kind
capabilities(): { write: boolean }
list(deadline): Promise<{ entries: CatalogEntry[], unreadable: { sourceId, reason }[] }>
get(name, deadline): Promise<CatalogEntry | null>
put(entry, expectedVersion | null, actor, deadline): Promise<CatalogEntry>   // null = create
```

Errors: `PortError` `Unreachable | Forbidden | Invalid | Conflict | Exists | Unsupported`.

## CoverageCell / CoverageRow (wire)

`CoverageCell = { column, family, state, label, href, reason: string | null }`;
`CoverageRow = { service, displayName, entity: "service:<name>", cells: CoverageCell[], gaps }`;
`Coverage = { columns: string[], rows: CoverageRow[], sources: { name, reachable, readAt }[] }`.
