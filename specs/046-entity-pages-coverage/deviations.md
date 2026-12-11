# Deviations: spec 046 (TASK-46)

## Phases 1 and 2

- **D1. No YAML dependency; the block is JSON.** The repository has no direct YAML parser (`yaml`
  appears only as a transitive peer of vite). Per the plan ("record it before adding any
  dependency"), none is added. The catalog file (`catalog-file`) and the Akashic entry's
  `infra-plane-service` fenced block hold **JSON, which is valid YAML 1.2**; they are read with
  `JSON.parse` and written with `JSON.stringify` (2-space indent, so strings never contain raw
  newlines and a code fence inside a text field cannot end the block). Consequence: a
  hand-written YAML file with comments or block style is not read; the adapter reports it as
  `Invalid`. A YAML reader can replace the parse call later with no port change.
- **D2. Shared record codec lives in core.** `packages/core/src/app/catalog-record.ts`
  (`toCatalogRecord`, `parseCatalogRecord`, `validateCatalogInput`) holds the entry's stored form
  and its validation, reusing the contracts schemas, so the file and Akashic adapters cannot drift.
  Not in the planned structure list; adapters keep only I/O.
- **D3. Registry-code position test.** `packages/contracts/test/runtime.test.ts` asserted the four
  runtime codes were the last four but one; spec 046 appends four codes after spec 045's, so its
  slice moves from `(-5, -1)` to `(-9, -5)`. The assertion's meaning is unchanged.
- **D4. File adapter extras.** `createFileCatalog` takes `path: null` (in memory), `seed`,
  `readOnly` and `mustExist`. The in-memory form with `demoCatalogEntries()` is what
  `IP_CATALOG=fake` will use in T009. The demo catalog places three services on the fake
  runtime's stacks: `shop` (stack with a worker whose log has no cap), `proxy`
  (`backup.expected: none`) and `scratch` (the `ungrouped` stack, whose image is `:latest`).
  The file adapter's `sourceId` is the entry name.
- **D5. Duplicate names.** The port reports two entries with one name as two `unreadable` rows
  (`<name>#<index>` for the file adapter) with reason `duplicate name`; `get` returns null.
- **D6. Shared MCP client lives in `source-akashic`.** The transport, connect, deadline and
  tool-call code moved unchanged from `createAkashicSource` into
  `packages/source-akashic/src/client.ts` (`createAkashicClient`, `ToolFailure`), exported from
  the package; the source's tests pass untouched. `catalog-akashic` depends on `source-akashic`
  and can take an existing client (`client` option) so one connection serves both.
- **D7. Compose service lookup uses `list_resources`, not `find_resources_by_attribute`.** Akashic's
  Compose parser (`internal/parser/compose`) emits kind `compose_service` with ref
  `<compose file>#<service>` and title `compose_service:<service>`, and no `name` attribute, so an
  attribute search by name finds nothing. The adapter lists `compose_service` resources (limit
  1000) and adds the `about` relation only when exactly one ref ends in `#<name>`; none or
  several (the same name in two repositories) gives no relation, and a failed lookup never fails
  the write.
- **D8. Akashic entry rewrite (revised by orchestrator ruling).** `put` rewrites only the purpose
  paragraph and the fenced block; operator text outside them, before or after the block, is kept
  (`mergeEntryBody`). The purpose paragraph is the old purpose when the body starts with it;
  otherwise the new purpose is put first and the rest is left alone. Existing tags beyond the two catalog tags are kept.
- **D9. Unreadable reasons (Akashic).** `no infra-plane-service block`, `block is not closed`,
  `block is not valid JSON`, `invalid fields: <paths>`, `name does not match the entry's tag`,
  `duplicate name`. The parser reads the LAST fenced block, so a fence quoted in the purpose
  cannot replace it. An Akashic error result becomes `PortError("Invalid")` without Akashic's text.
- **D10. Lockfile.** `pnpm-lock.yaml` gained importers for `catalog-file` and `catalog-akashic`;
  `--offline` lacked registry metadata for the new importer, so `--prefer-offline` was used.
  The new packages are referenced from the root `tsconfig.json`.

## Phase 3

- **D11. Stray build output removed.** T005 had committed compiled `.js` beside the `.ts` sources in
  `packages/catalog-akashic` (`src/index.js`, `test/*.js`); a stale `.js` shadows its `.ts` in
  vitest. They were removed in the T005 follow-up commit.
- **D12. `Coverage.sources[].readAt` is nullable.** A source never read (or unreachable at start)
  has no read time; the schema in `packages/contracts/src/coverage.ts` now allows null so it stays
  listed instead of vanishing from the matrix's provenance.
- **D13. "Needs you" column is a seam, not built.** No inbox service exists on this branch and the
  contract's column list has no such column; `coverage.ts` carries a `SEAM(needs-you)` comment
  naming where it plugs in.
- **D14. Coverage cell decisions beyond R3.** Gap count = cells that are a Backup flag or a
  Coverage-family gap (a Check state such as `down` is not a coverage gap). Monitored looks up
  `service:<name>` first, then the placement entity (`stack:`, `host:`, `vm:`), because health
  places no check on a service key yet. Backed up / Restore-tested with no declared backup use
  subject `service:<name>`; a subject the backup service does not know is a gap in both. Image-pinned
  and Log-capped read the workloads of the placement's stack only; host and VM placements are
  not-applicable for Image-pinned and absent for Log-capped; a stack the runtime has not seen gives
  no cell for either. A workload with no image counts as unpinned. Documented resolves by shape
  (URL or `akashic:<id>`) unless the server passes `docResolves` (the context engine, T009).
- **D15. Catalog service details.** `catalog.ts` adds `catalog.*` codes to `GateErrorCode`
  (domain/plan.ts). Port `Exists` and `VersionConflict` map to `catalog.conflict`, `Forbidden` to
  `catalog.read_only`, `Unreachable` to the existing `unreachable`. A failed read serves the last
  good list with `unreachable` set and is retried on the next call, not after the 30 s ttl.
- **D16. Operations gating.** The three read operations `requires` `catalog.configured` and
  `update_service` requires `catalog.write` (ADR-0022 point 4), so with no catalog, or a read-only
  one, they are left out of every tool set; `portFeatures` gained a `catalog` entry from
  `OperationServices.catalog`. `update_service` is registered but named in
  `OPERATOR_ONLY_OPERATIONS` and left out of `DEFAULT_AGENT_TOOL_SET` (now 27 of 28 registered);
  `CatalogService.put` also refuses a non-operator actor. `list_services` returns `readAt` and
  `unreachable` besides `entries` and `unreadable` (T010 may extend `catalogListSchema`). The
  golden tool list (`mcp-tools-list.golden.json`) is unchanged: its harness configures no catalog;
  T009 wiring decides whether a catalog-bearing golden is wanted.

## Phase 4

- **D17. `GateError` carries optional `details`.** `audited` sends it in the error envelope, so
  `PUT /api/services/:name` can answer 409 `catalog.conflict` with `details.current` (the stored
  entry, or null). No other route sets it.
- **D18. Catalog file is JSON.** `IP_CATALOG_FILE` holds `{ "services": [...] }` as written by
  `catalog-file` (D-earlier: JSON, valid YAML); a missing file is an empty catalog, not an error.
  `IP_CATALOG_FILE` alone selects `IP_CATALOG=file`, as `IP_HEALTH_SOURCES_FILE` does for health.
- **D19. Coverage gets the backup service always.** The backup service always exists (the hypervisor
  source), so the Backed up and Restore-tested columns are present whenever a catalog is; a service
  with no declared subject shows a gap there (D14). Monitored and the runtime columns appear only
  when the health or runtime service exists.
- **D20. `docResolves` is async-primed.** The coverage service's callback is synchronous, so for
  `IP_CATALOG=akashic` the wiring wraps `coverage.get()`: it looks up each `akashic:<id>` ref with
  `get_knowledge` first (cached per catalog `readAt`; a failed lookup is not cached and counts as
  unresolved), then builds the matrix. Other catalogs resolve by shape. No outbound fetch of URLs.
- **D21. createApp builds the catalog.** Like health, `createApp` builds the catalog and coverage
  services from the configuration when `AppDeps` omits them; start-up needs no change. The catalog
  has no timers, so nothing starts or stops.
- **D22. `catalogListSchema` gains optional `readAt` and `unreachable`** (orchestrator ruling).
- **D23. Catalog-bearing golden.** `mcp-tools-list.catalog.golden.json` (22 tools: the 19 plus
  `list_services`, `get_service`, `get_coverage`) from a second harness; the original golden is
  unchanged. `update_service` stays out of an agent key's list.


## Merge of TASK-66 and TASK-45/TASK-100

- **D24. `update_service` has no preview.** The Inbox merge added a test that every `record`
  operation carries a `preview` (the chat confirmation flow settles a record write through it).
  `update_service` is a `record` operation that never enters the chat set (it is in
  `OPERATOR_ONLY_OPERATIONS`; the web form writes through `PUT /api/services/:name`), so the test
  now requires a preview of the `inbox_*` operations only and lists `update_service` among the
  record operations. A chat confirmation of a catalog edit is a later card.
- **D25. Tool counts after the merge.** The default agent set is 27 operations without a catalog
  and 30 with one (`list_services`, `get_service`, `get_coverage`); `update_service` and the three
  `inbox_*` write operations are operator only. The catalog tools sit before `list_timeline` in the
  set because the set follows registry order. `mcp-tools-list.catalog.golden.json` was regenerated
  (it gained `list_timeline`, `inbox_list`, `inbox_item`); `mcp-tools-list.golden.json` is
  unchanged.

## Phase 5

- **D26. The Needs you column is built (D13 closed).** `COVERAGE_COLUMNS` gains `needs-you` first
  and `COVERAGE_FAMILIES` gains `count` (the cell's `state` is the number). The coverage service
  takes an optional `inbox` (`list()`); with it, a service's count is the shown Inbox items whose
  entity is the service (`service:<name>`), its backup subject or its placement entity. It is
  never a gap. A failed Inbox read leaves the column out for that read. `createApp` builds the
  Inbox before the catalog and passes it to the coverage service.
- **D27. Coverage family and cell.** The state table gains `Coverage` (covered, gap,
  not-applicable) with `SquareX` and `CircleMinus`, per additions §1.2; no new hue, the token gate
  passes. `CoverageCell` (ui) is the icon-only pill as one link, its name and tooltip
  `<Column>: <label> (<reason>)`, with the `--ring` outline for `highlight`. The "Needs you" cell is
  text, not a pill. In the gaps list a gap is the cell's family pill with the column as its detail
  ("gap: Log-capped"); the label and reason are in the link's tooltip.
- **D28. Service tabs and where they read.** Changes passes the stack key when the service has a
  stack, else `service:<name>` (R4; the filter takes one entity). Health shows the entity health of
  `service:<name>` and, when that has nothing, of the placement entity, the order the Monitored
  column uses (D14). Backups is shown when the backup service knows the subject (`service:<name>`
  or the declared one). Logs is shown only when the stack is placed and its host can read logs, and
  is the stack's Logs tab body, moved to `components/stack-logs.tsx` because a route module may not
  export a component another route imports.
- **D29. Docs tab.** Which reference resolves is not on the wire, only the Documented cell. When
  that cell is a gap and the entry lists documents, every reference shows "not found"; otherwise
  none is marked. Documents the context engine returns for the service beyond the catalog's
  references are not listed (no API for them yet).
- **D30. Edit is in place.** "Edit facts" opens the form on the Overview instead of its own route;
  "Add a service" is `/estate/services/new` as in the contract. Both use one `ServiceForm`.
- **D31. Explain.** `ExplainButton` calls the assistant's `askText` (TASK-99) with
  `explainPrompt(kind, name)` and the button as opener, on the service, stack and VM pages. It is
  absent outside the assistant provider and on the Ask screen.
- **D32. `ApiError` carries `details`.** `readErrorEnvelope` returns the envelope's `details`, so a
  `catalog.conflict` answer's stored entry reaches the form (`conflictCurrent`).
- **D33. The tree.** Services sit under their stack, else under the VM their VM id or host names,
  else in a `Services` group after `Hosts`. A service row's flag is the most urgent of its gap
  cells (a backup flag outranks a bare coverage gap on a tie); `TreeFlag` gains the `Check` and
  `Coverage` families, and a service's flag rises to its stack, VM, node and realm.
- **D34. Not done here.** The command bar does not search services or stacks (it searches nodes and
  VMs, as before). Screenshots at 1440 and 390 px in light and dark were not taken: the e2e stack
  cannot run in this environment. `e2e/coverage.spec.ts` lints but was not run.
- **D35. Tests not run red first.** `ExplainButton`, the explain page tests and the form tests were
  written with or after their implementation; the page, matrix, tree, library and cell tests were
  run red first.
