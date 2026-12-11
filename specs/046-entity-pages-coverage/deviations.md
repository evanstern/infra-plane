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

