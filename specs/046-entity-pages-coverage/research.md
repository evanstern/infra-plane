# Research: Service pages and the coverage matrix

## R1. Where per-service facts live (Q6, operator)

- **Decision:** a runtime-neutral **service catalog port** (ADR-0028). First adapter: **Akashic**
  (read and write), per the operator: "For my purposes the port's adapter can simply write and read
  to/from Akashic." A file adapter (YAML) serves tests and the demo; an IaC-repo adapter can come
  later.
- **Rationale:** Akashic already holds the operator's curated knowledge and parses the IaC repos
  into resources (Compose services among them), so catalog entries can point at the resources they
  describe.

## R2. Akashic adapter

Akashic's MCP knowledge tools (read from Akashic's own source, `internal/mcpserver/tools_knowledge.go`):
`get_knowledge_by_tag`, `get_knowledge`, `add_knowledge` (title, body, category, tags, scope,
relations), `update_knowledge` (patch; tags replace-on-set), `delete_knowledge`.

- One entry per service: category `notes`, tags `infra-plane-catalog` and
  `infra-plane-service:<name>`, title `Service: <name>`, scope `global`.
- Body: a short human paragraph (the purpose) followed by one fenced block
  ` ```infra-plane-service ` holding the entry as YAML. The adapter reads only the fenced block;
  an entry without a parseable block is reported as unreadable with its id.
- Relation `{ predicate: "about", object_kind: <compose service kind>, object_ref: <ref> }` when
  `find_resources_by_attribute` or `list_resources` finds a Compose service with the same name;
  otherwise none. The implementer reads Akashic's compose parser for the exact kind name.
- Concurrency: the block carries `version`. `put` re-reads the entry, refuses with `Conflict` if the
  stored version differs from the expected one, then writes version + 1 with `update_knowledge`.
  This is check-then-write, not atomic; acceptable for one operator, and stated in ADR-0028.
- Connection: reuse `IP_AKASHIC_URL` and `IP_AKASHIC_TOKEN` and the MCP client of
  `packages/source-akashic` (factor a shared client if needed; no duplicate transport code).
- Tests run against a fake MCP server; never the operator's Akashic (OC-6 spirit).

## R3. Coverage rules

| Column         | Source                         | covered / state                                                                 | gap                                         | not-applicable                 |
| -------------- | ------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------ |
| Needs you      | Inbox (when on main)           | a count as text                                                                 |                                             |                                |
| Monitored      | health service                 | worst Check state of the service's checks (Check family)                        | no checks                                   |                                |
| Backed up      | backup service                 | worst flag among no backup, verification failed, overdue, size drop; else newest verification state | (the `no backup` flag)                  | backup.expected = none         |
| Restore-tested | backup service                 | worst of restore failed, unproven, proof stale; else "passed"                   | (flags)                                     | backup.expected = none         |
| Documented     | catalog + context engine       | ≥ 1 doc ref that resolves                                                        | none, or none resolves                      |                                |
| Image-pinned   | workload runtime               | every workload image has a tag other than `latest`, or a digest reference        | any unpinned                                | placement has no stack         |
| Log-capped     | workload runtime (`logCap`)    | every workload has `logCap.maxBytes`                                             | any `{ maxBytes: null }`                    | no runtime report (`logCap` absent) → cell absent for that service, column kept |

Row order: services with the most gaps first, then by name.

## R4. Service entity

- Key `service:<name>`; tree level under its stack (or under its host/VM when it has no stack).
- Tabs (SPEC §7.2 order, shown only with content): Overview, Backups, Health, Changes, Logs, Docs.
  Backups reuses the built subject page for `service:<name>` when the backup service knows the
  subject. Health uses TASK-66's entity health. Changes uses the timeline with entity
  `service:<name>` plus its stack (the timeline filter takes one entity; the tab passes the stack
  key when the service has one — record this). Logs reuses the stack Logs tab component.
- "Explain <name>": a suggestion in the assistant panel's profile for entity views when TASK-99 is
  on main; otherwise an Overview link to `/ask?scope=<entity key>`.

## R5. Writes

- `update_service` is a `record` operation (ADR-0022): operator only, one confirm in chat, audited.
  The web form saves through `PUT /api/services/:name` (audited `catalog.put`). "Add a service" is
  the same with a new name. No delete.

## R6. Dependencies on other lanes

- Coverage family pills: added here per additions §1.2 (covered, gap, not-applicable).
- Inbox count column: only if TASK-98 is on main.
- Assistant panel suggestion: only if TASK-99 is on main.
