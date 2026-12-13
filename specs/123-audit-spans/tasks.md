# Tasks: audit spans and approval guard

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-86, spec 123, ADR-0111.
Commit each task as `TASK-86 T0xx: <summary>`. Tests first.

- [x] T001 ADR-0111 (Proposed) and README row
- [x] T002 Tests, then build: span projection (semconv map, deterministic ids, content switch)
- [x] T003 Tests, then build: exporter port, otlp-http and fake adapters
- [x] T004 Tests, then build: config + realm section, settings records and operations, export job
      with cursor and settle window, API routes and Cedar
- [x] T005 Tests, then build: Audit page "Export spans", Settings "Audit export"; demo; e2e walk
- [x] T006 Approval guard: audit each approval surface, record findings in the spec notes, fix the
      gaps (raw change beside agent text, approval bound to the shown version)
- [x] T007 Docs: docs/audit-export.md, deploy.md, adopting.md row, help notes
- [x] T008 `pnpm check` and record totals here

## Results (T008)

`pnpm check --continue`: 360 of 360 tasks passed. Tests: core 3178, server 1212 (136 files), web
1282, ui 433, contracts 582, store-postgres 41, store-memory 20, api 16, audit-export-otlp 8,
audit-export-fake 2. The e2e walk `e2e/audit-export.spec.ts` passed against a natively run server
with the demo environment.

