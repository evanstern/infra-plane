# Feature Specification: Audit log without polling rows

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-124 · **Spec:** 101
**Status:** Final pending the operator's answer on the read rule (AC 4 changes ADR-0009, so it
was asked by decision card per W4-OC-1; built on the recommended option).

## Context

Live test 8 (2026-12-12): the plan page reloads the plan every 2 seconds while a change applies
(`apps/web/app/routes/plans.$id.tsx`). Every reload runs through the UI audit wrapper
(`apps/api/src/api/audited.ts`) and writes a row. In 3 minutes the log gained 90 `get_plan` rows
beside 3 rows that recorded decisions; over the evening about 40 of 1,778 rows were changes or
decisions. ADR-0009 says every tool call is written to the audit log, so the rule itself changes.

## Design decisions

- **D1. Row kind.** Every new audit row carries `kind: "read" | "change"`, hashed like the other
  fields and absent on older rows (the `actorKey`/`vmid` pattern in `domain/audit.ts`).
  - Registry operations (MCP, the chat tool loop, anything walking the operation registry):
    effect class `read` or `ui` is `read`; `record` and `change` are `change` (ADR-0022).
  - The UI wrapper `audited()`: a GET or HEAD request is `read`; every other method is `change`.
    A route may override with an explicit `kind` option where the method misleads.
  - Every other `audit.record` caller (sign-in and sign-out, agent keys, alert intake, gate
    approvals and applies, refusals at the MCP door) writes `change`. `kind` is a required field
    of `AuditInput`, so no caller is left out silently.
- **D2. Repeated reads are written once per window.** In `createAuditService`, a row with
  `kind: "read"` and outcome `allowed` or `succeeded` is not written when a row with the same
  actor key, outcome,
  surface, `via`, tool, target and args (canonical JSON) was written less than the window ago.
  The window is measured from the last row actually written, so a page left open for an hour
  writes one row every window, which still shows who watched what.
  - Refused and failed reads are always written. Every `change` row is always written.
  - Window: `IP_AUDIT_READ_WINDOW_SEC`, default 600, 0 writes every read (the old behaviour),
    schema-checked at startup (integer 0..86400), error names `docs/deploy.md`.
  - State is an in-memory map in the audit service (one process, ADR-0012), bounded to 5,000
    keys with oldest-first eviction; a restart only means one more row. The clock is the
    service's injected clock (W4-OC-5).
  - A skipped read returns the last written entry for that key, so callers keep their type.
- **D3. Audit view.** The audit page gains a "Show" control: "Changes and decisions"
  (default, `kind=change`) and "Everything" (no kind filter). The API and `queryAudit` gain an
  exact-match `kind` filter. Rows written before this release have no `kind` and appear under
  Everything only; the page says so in one line under the control. Any MCP or registry audit
  query operation gains the same optional filter.
- **D4. ADR.** ADR-0085 "Audit repeated reads once per window" amends ADR-0009's bullet "Every
  tool call is written to infra-plane's audit log": every change, approval, refusal and failure
  is written; a successful read is written once per actor, tool, target and arguments per
  window. ADR-0009 stays Accepted with a pointer to 0085 in the ADR index.
- **D5. Docs.** `docs/deploy.md` row for `IP_AUDIT_READ_WINDOW_SEC`; the audit docs (or the
  wiki note on audit, if one lists `audit-service.ts`) describe the kind field and the window.

## Acceptance criteria

1. An open page that reloads on a timer does not add one audit row for each reload.
2. Every change, approval, refusal and apply is still written to the audit log.
3. The audit view shows changes and decisions first, and can show routine reads on request.
4. If the rule for which reads are audited changes, an ADR records the new rule.

## Tests

- Core, fixed clock: 90 identical `get_plan` reads over 3 minutes write 1 row; a read 10 minutes
  after the last written row writes a second; different args or target write separate rows;
  a refused read is always written; window 0 writes every read; the hash chain verifies.
- API: a GET route writes `kind: "read"`, a POST route `kind: "change"`; `kind` filter on the
  audit query.
- e2e: open a plan page while it polls for a while, then the audit page lists one `get_plan`
  read under Everything and none under Changes and decisions; an approval shows under the
  default.
