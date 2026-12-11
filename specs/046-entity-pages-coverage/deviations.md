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
