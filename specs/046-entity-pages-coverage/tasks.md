# Tasks: Service pages and the coverage matrix (spec 046, TASK-46)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/surfaces.md`,
`quickstart.md`. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read plan, research, data model and contract first; do not
  change them; record deviations in `deviations.md`.
- Commit per task as `TASK-46 T0NN: …`. Never push, rebase, stash, or run backlog commands.
- No e2e locally. Never contact the operator's Akashic or any real host. Placeholders only; no
  `vm-1NN` strings. `pnpm check` (`--continue`, only store-postgres may fail) and
  `bash scripts/check-denylist.sh` before finishing. Tick tasks here.

## Phase 1: Decision, contracts, port

- [x] T001 docs/adr/0028-service-catalog-port.md (Accepted; quote the operator's Q6 answer; extends ADR-0005, ADR-0011, ADR-0022, ADR-0026; states the check-then-write concurrency of the Akashic adapter) and README index
- [x] T002 [P] packages/contracts/src/catalog.ts and coverage.ts; registry codes; tests
- [x] T003 Port types and the contract suite (create, get, list, version conflict, unreadable entries, read-only adapter)

## Phase 2: Adapters

- [x] T004 [P] packages/catalog-file (YAML file; writes atomically by rename) + demo catalog placed on the fake runtime's stacks (one service with an unpinned image, one with `backup.expected: none`)
- [x] T005 packages/catalog-akashic per research R2, tested against a fake MCP server; shared MCP client with source-akashic (no duplicate transport)

## Phase 3: Core

- [x] T006 Catalog service (cached list with read time, get, put with actor and audit-ready result) tests then implementation
- [x] T007 Coverage service per research R3 (columns present only when their source is configured) tests then implementation
- [x] T008 Operations `list_services`, `get_service`, `get_coverage` (read) and `update_service` (record, operator only); golden tool list; tests

## Phase 4: Server and API

- [x] T009 Config `IP_CATALOG` (`akashic` | `file` | `fake`), `IP_CATALOG_FILE`; wiring; demo compose
- [x] T010 Routes per contract; tests

## Phase 5: Web

- [x] T011 Coverage family pills per additions §1.2; coverage cell per §4.5; gallery; tests
- [x] T012 `/estate` matrix and narrow gaps list; empty-catalog fallback; tests; screenshots 1440/390 light/dark
- [x] T013 Service entity: tree level, `EntityKind` "service" with tabs, Overview/Docs content, Backups/Health/Changes/Logs reuse; tests
- [x] T014 Edit form and "Add a service" (record write with conflict handling); "Explain <name>" per research R4; tests

## Phase 6: E2E and docs

- [x] T015 e2e/coverage.spec.ts (quickstart 2, 4, 5)
- [x] T016 docs: catalog configuration and the Akashic entry format; README; biome format docs
