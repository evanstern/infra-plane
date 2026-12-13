# Plan: audit spans and approval guard

**Task:** TASK-86 · **Spec:** [spec.md](spec.md)

## Files

- **ADR:** `docs/adr/0111-audit-spans.md` (Proposed; extends ADR-0009, ADR-0085) and a README row.
- **core:**
  - `app/audit-spans.ts`: a pure projection of audit rows to OTLP JSON spans, with deterministic ids
    and the semconv map;
  - `ports/audit-span-exporter.ts`;
  - the export job: a cursor record, a settle window, the injected clock;
  - operations `audit_export_status` and `audit_export_set`. Settings records sit over the file, as
    host access does it (spec 064); records go in the generic `records` table.
- **packages:**
  - `audit-export-otlp`, the OTLP/HTTP JSON adapter, which takes an injectable fetch;
  - `audit-export-fake`. Fold this into the core test helpers if that is the house pattern.
- **apps/server:**
  - config `IP_AUDIT_EXPORT_FILE` and `IP_AUDIT_EXPORT_CONTENT`;
  - a realm section in `packages/contracts/src/realm.ts`. Then run
    `UPDATE_REALM_SCHEMA=1 npx vitest run test/realm-docs.test.ts` and add a row to
    `docs/adopting.md`;
  - wiring in both `index.ts` and `createApp`.
- **apps/api:**
  - `GET /api/audit/export`;
  - settings routes, added to `SETTINGS_ALL` for Cedar;
  - the export route reuses the audit read right.
- **apps/web:**
  - the Audit page gets an "Export spans" action;
  - Settings gets an "Audit export" section;
  - the approval surfaces get the D3 fixes.
- **Demo:** a fake exporter, with push on in the demo so Settings shows a cursor; one e2e walk.
- **Docs:** `docs/audit-export.md`, `deploy.md`, help notes.

## Tests (first)

- **Projection:** a turn with three tool calls is one trace with four spans. A plan lifecycle is one
  trace. Ids are stable across runs. Every span carries its row's seq and hash. With content off,
  no args appear.
- **Exporter:** the OTLP body shape, headers by reference, and retry.
- **Job:** the cursor advances only on success; the settle window holds an open turn; the job is
  clock-shift safe.
- **Route:** range cap, Cedar, and the OTLP JSON parses.
- **Guard:** each approval surface shows the raw change. An approve with a stale version or digest
  is refused.
