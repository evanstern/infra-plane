# Tasks: Edit host access in the app

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-113, spec 064.
Commit as `TASK-113 T0xx: <summary>`. Tests first.

## Phase 1: Core, adapters, operations, API

- [x] T001 Tests: record schema and validation (known-hosts lines, key names), layering with per-field source, disable and reset, key status at use, no key values anywhere, provider-based SSH targets (a change applies on the next call), `IP_HYGIENE=ssh` with no file, operations (preview, inverse, operator-only, conflict), API
- [x] T002 Build: record type, host access service, layering, SSH adapters over a provider, host wiring, config, operations and golden, API routes, ADR-0043, docs

## Phase 2: Web

- [x] T003 Web tests, then build: Settings → Host access (table, source badges, status, add and edit form with key names only, test connection, disable, enable, reset), read-only note in fake mode
- [x] T004 e2e (not run locally)
- [x] T005 Screenshots into `specs/064-host-access-settings/screens/`
- [x] T006 `pnpm check` and record totals

## Totals (T006)

`pnpm check --continue`: 174 of 175 tasks succeeded. The one failure is the allowed
`@infra-plane/store-postgres#test` (3 files failed, 37 tests skipped: no database in the container).
Tests passed across all packages other than store-postgres: 4486 passed, 60 skipped
(web 774, server 585, core 1586, contracts 266, ui 313, host-ssh 110).
