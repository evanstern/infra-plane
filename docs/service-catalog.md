# Service pages and the coverage matrix: the catalog

infra-plane knows VMs, stacks, workloads, checks and backups. The **service catalog** adds the
thing the operator thinks in: a named service, what it is for, where it runs, which documents
describe it and whether a backup is expected. Each service gets a page, and the coverage matrix on
Estate (`/estate`) shows every service against Monitored, Backed up, Restore-tested, Documented,
Image-pinned and Log-capped, with a Needs you count from the Inbox. The decision is
[ADR-0028](adr/0028-service-catalog-port.md); the design is `specs/046-entity-pages-coverage/`.

Everything below uses placeholders. Replace them in deployment configuration, never in this
repository.

## Choosing the catalog

Set `IP_CATALOG` to one of three values (full list in [`deploy.md`](deploy.md)):

| Value     | Where the entries live                                          | Writes | Use                           |
| --------- | --------------------------------------------------------------- | ------ | ----------------------------- |
| `akashic` | One curated knowledge entry per service, in Akashic.            | yes    | The operator's deployment.    |
| `file`    | One JSON file, `IP_CATALOG_FILE`, written atomically.           | yes    | A deployment with no Akashic. |
| `fake`    | An in-memory catalog of three demo services. Not in production. | yes    | The demo stack and tests.     |

Unset, with no `IP_CATALOG_FILE`, there is no catalog: the service pages are absent, the matrix is
empty, Estate shows the node and VM list with "Add a service", and a save is refused as read-only.
Setting `IP_CATALOG_FILE` alone selects `file`.

`akashic` reuses the Akashic connection of Cited Q&A: `IP_AKASHIC_URL` and, when the endpoint
needs one, `IP_AKASHIC_TOKEN`. Start-up is refused without the URL. Do not point it at a real
Akashic until the operator has said so; tests use a fake MCP server.

## The Akashic entry format

The adapter keeps one knowledge entry per service, through Akashic's MCP knowledge tools:

- **Title:** `Service: <name>`. **Category:** `notes`. **Scope:** `global`.
- **Tags:** `infra-plane-catalog` and `infra-plane-service:<name>`.
- **Relation:** an `about` relation to the matching Compose service resource, when exactly one
  `compose_service` resource in Akashic has that name. No relation is written otherwise, and a
  failed lookup never fails the save.
- **Body:** the purpose as a short paragraph, then one fenced block named `infra-plane-service`
  that holds the entry as JSON (which is valid YAML 1.2). Only the block is read back; text you
  write before or after it is kept when infra-plane saves. If a body holds several blocks, the
  last one is read.

````text
Sells things to customers.

```infra-plane-service
{
  "name": "shop",
  "displayName": "The shop",
  "purpose": "Sells things to customers.",
  "placement": { "stack": "docker-example-01/shop" },
  "docs": [
    { "title": "Runbook", "ref": "https://docs.example.internal/shop/runbook" },
    { "title": "Design note", "ref": "akashic:<entry id>" }
  ],
  "backup": { "expected": "subject", "subject": "service:shop" },
  "dependsOn": [{ "service": "database", "label": "reads" }],
  "notes": "",
  "version": 3,
  "updatedAt": "2026-12-11T10:00:00.000Z",
  "updatedBy": "operator@example.internal"
}
```
````

Fields:

- `name`: the key, `[a-z0-9][a-z0-9-]{0,62}`. It must match the `infra-plane-service:<name>` tag.
- `placement`: `{ "stack": "<host>/<stack>" }`, `{ "host": "<name>" }`, `{ "vmid": <number> }` or
  `null`. The stack form is what ties the service to its workloads, so Image-pinned and
  Log-capped have evidence and the page can show its Logs tab.
- `docs`: up to 20 `{ title, ref }` rows. A `ref` is a URL or `akashic:<id>`.
- `backup`: `{ "expected": "subject", "subject": "vm:<id>" | "service:<name>" }`,
  `{ "expected": "none", "reason": "..." }` or `null`. With `none`, Backed up and Restore-tested are
  not applicable and the reason is the tooltip. With `null`, the subject `service:<name>` is looked
  for, and a gap shows when the backup service does not know it.
- `dependsOn`: up to 20 `{ service, label }` rows, the services this one needs. `service` is a
  catalog name (a name not in the catalog is kept and shown as an unknown service); `label` is 1 to
  40 characters, such as `reads`, `routes to` or `calls`; a service cannot name itself. Optional:
  an older entry reads as no links. The rows are the Declared edges of the dependency map
  ([`dependencies.md`](dependencies.md)); edit them with "Add a dependency" on the edit form.
- `household`: optional, `{ "show": true, "name": "...", "description": "..." }`. A service with
  `show: true` is listed on the household status page ([`household-status.md`](household-status.md))
  under `name` (up to 80 characters; empty uses `displayName`) with an optional one-line
  `description` (up to 200). Edit it under "Household status page" on the edit form. Absent: not
  listed.
- `version`: a whole number from 1. The adapter writes it; every save adds 1.

An entry that does not parse is listed on Estate as an unreadable entry, with its Akashic id and
the reason, and is never guessed at. Two entries with one name are both listed as unreadable until
one is fixed.

**Concurrency.** A save carries the version the editor saw. The adapter re-reads the entry, refuses
with a conflict (HTTP 409, `catalog.conflict`, the stored entry in the answer) when the stored
version differs, and otherwise writes version + 1. This is check then write, not atomic: two
writers in the same instant can both succeed. That is accepted for one operator (ADR-0028).

## The file format

`IP_CATALOG_FILE` holds `{ "services": [ ... ] }`: the same entry objects as above, with
`updatedAt` and `updatedBy` optional on a hand-written file. A missing file is an empty catalog; the
first save creates it. The file is JSON, not YAML with comments: a hand-written YAML file is
reported as invalid.

## Who can read and write

- Reading: any signed-in operator. An agent key has `list_services`, `get_service` and
  `get_coverage` over MCP.
- Writing: only an operator, from the Edit facts form or "Add a service". A save is a record write:
  `PUT /api/services/:name` with the CSRF token, audited as `catalog.put`, version-checked. An
  agent cannot write the catalog (`update_service` is not in any agent tool set). There is no
  delete.

## How each column is decided

| Column         | Covered when                                                            | Gap when                                                  |
| -------------- | ----------------------------------------------------------------------- | --------------------------------------------------------- |
| Needs you      | A count of Inbox items on the service, its backup subject or its place. | Never a gap; shown as a number.                           |
| Monitored      | A check is placed on the service, or on its stack, host or VM.          | No check is placed. A check that is down shows its state. |
| Backed up      | The backup subject has a backup with no flag; shows its verification.   | No backup, verification failed, overdue, size drop.       |
| Restore-tested | A restore of the subject has been proven and the proof is current.      | Restore failed, unproven, proof stale.                    |
| Documented     | At least one `docs` reference resolves.                                 | None listed, or none can be found.                        |
| Image-pinned   | Every workload image has a tag other than `latest`, or a digest.        | Any image is unpinned. Not applicable with no stack.      |
| Log-capped     | Every workload reports a log size cap.                                  | Any workload's logs grow without a cap.                   |

A column whose source is not configured (no runtime, no health source, no Inbox) is left out, not
shown empty. A URL reference counts as resolving by its shape; an `akashic:<id>` reference is
looked up in Akashic when the catalog is `akashic`. Rows are ordered by most gaps, then name.
Below 700 px the matrix becomes a list of each service's gaps.

## Walk-through

`specs/046-entity-pages-coverage/quickstart.md` walks the demo stack (`IP_CATALOG=fake`); the
browser walk is `e2e/coverage.spec.ts`.
