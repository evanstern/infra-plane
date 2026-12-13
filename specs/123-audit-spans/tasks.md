# Tasks: audit spans and approval guard

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-86, spec 123, ADR-0111.
Commit each task as `TASK-86 T0xx: <summary>`. Tests first.

- [x] T001 ADR-0111 (Proposed) and README row
- [x] T002 Tests, then build: span projection (semconv map, deterministic ids, content switch)
- [x] T003 Tests, then build: exporter port, otlp-http and fake adapters
- [x] T004 Tests, then build: config + realm section, settings records and operations, export job
      with cursor and settle window, API routes and Cedar
- [ ] T005 Tests, then build: Audit page "Export spans", Settings "Audit export"; demo; e2e walk
- [ ] T006 Approval guard: audit each approval surface, record findings in the spec notes, fix the
      gaps (raw change beside agent text, approval bound to the shown version)
- [ ] T007 Docs: docs/audit-export.md, deploy.md, adopting.md row, help notes
- [ ] T008 `pnpm check` and record totals here
