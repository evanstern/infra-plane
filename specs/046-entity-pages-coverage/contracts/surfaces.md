# Contract: catalog and coverage surfaces

## HTTP (all audited)

| Route                         | Answer                         | Audit tool      |
| ----------------------------- | ------------------------------ | --------------- |
| `GET /api/services`           | `{ entries, unreadable }`      | `catalog.list`  |
| `GET /api/services/:name`     | `CatalogEntry`                 | `catalog.get`   |
| `PUT /api/services/:name`     | `CatalogEntry` (body: entry fields + `expectedVersion: number \| null`) | `catalog.put` (record write, operator only, CSRF as other writes) |
| `GET /api/coverage`           | `Coverage`                     | `coverage.get`  |

New registry codes appended at the end: `catalog.conflict` (409), `catalog.not_found` (404),
`catalog.read_only` (409, adapter without write), `catalog.invalid` (400).
No catalog configured: `GET /api/services` → `{ entries: [], unreadable: [] }`; PUT → 409
`catalog.read_only`; `GET /api/coverage` → rows `[]`.

## Operations (ADR-0022)

- `list_services`, `get_service { name }`, `get_coverage` — effect `read`.
- `update_service { name, fields…, expectedVersion }` — effect `record`, operator only.

## Web

- `/estate`: the matrix when the catalog has entries; otherwise today's list with "Add a service".
  Column headings link to the Health report (Monitored) and the Backups report (Backed up,
  Restore-tested); other headings are plain text.
- `/estate/services/:service/(overview|backups|health|changes|logs|docs)`; `/estate/services/new`
  for "Add a service".
