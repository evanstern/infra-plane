# Tasks: Edit host access in the app

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-113, spec 064.
Commit as `TASK-113 T0xx: <summary>`. Tests first.

## Phase 1: Core, adapters, operations, API

- [x] T001 Tests: record schema and validation (known-hosts lines, key names), layering with per-field source, disable and reset, key status at use, no key values anywhere, provider-based SSH targets (a change applies on the next call), `IP_HYGIENE=ssh` with no file, operations (preview, inverse, operator-only, conflict), API
- [ ] T002 Build: record type, host access service, layering, SSH adapters over a provider, host wiring, config, operations and golden, API routes, ADR-0043, docs

## Phase 2: Web

- [ ] T003 Web tests, then build: Settings → Host access (table, source badges, status, add and edit form with key names only, test connection, disable, enable, reset), read-only note in fake mode
- [ ] T004 e2e (not run locally)
- [ ] T005 Screenshots into `specs/064-host-access-settings/screens/`
- [ ] T006 `pnpm check` and record totals
