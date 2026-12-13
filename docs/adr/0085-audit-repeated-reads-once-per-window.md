---

number: 0085
title: Audit repeated reads once per window
date: 2026-12-12
status: Accepted
tags: [audit, gate, operations]
---

# ADR-0085: Audit repeated reads once per window

## Context

ADR-0009 says every tool call is written to infra-plane's audit log. A page that reloads on a
timer (the plan page reloads every 2 seconds while a change applies) then writes a row for each
reload. In a live test, 3 minutes of one open plan page added 90 `get_plan` rows beside 3 rows
that recorded decisions, and over one evening about 40 of 1,778 rows were changes or decisions.
The log buries what it exists to show.

## Decision

This ADR amends one bullet of ADR-0009, "Every tool call is written to infra-plane's audit log".
ADR-0009 stays Accepted.

1. **Every change, approval, refusal and failure is written.** Nothing about writes, decisions or
   refused and failed calls of any kind changes.
2. **A read's `allowed` and `succeeded` rows are each written once per window.** A read row with
   outcome `allowed` or `succeeded` is not written when a row with the same outcome, actor,
   surface, `via`, tool, target and arguments was written less than the window ago. Refused and
   failed read rows are always written. The window runs from the last row actually written. The window is
   `IP_AUDIT_READ_WINDOW_SEC` (default 600; 0 writes every read; whole number 0 to 86400,
   checked at startup).
3. **Rows carry a kind.** Each new row has `kind: "read" | "change"`, hashed like the other
   optional fields and absent on older rows. Registry operations map effect class `read` and
   `ui` to `read`, `record` and `change` to `change` (ADR-0022). The UI wrapper maps GET and
   HEAD to `read` and every other method to `change`, with an explicit override per route.
   Every other writer passes `change`. `kind` is required on the audit input, so a new caller
   cannot omit it.
4. **The audit view and query filter by kind.** The page shows changes and decisions first and
   everything on request; `query_audit` and `GET /api/audit` accept an exact-match `kind`.

## Consequences

- An open page that reloads on a timer writes one row per window, which still shows who watched
  what and when.
- The remembered keys live in memory, bounded to 5,000 with the oldest dropped first (one process,
  ADR-0012). A restart only means one more row.
- A skipped read returns the last written entry for its key, so callers keep their type.
- The `allowed` intent row a read writes before it runs is collapsed on its own, as is the
  `succeeded` row, because the remembered key includes the outcome. Refused and failed reads are
  always written.
- Rows written before this release have no `kind` and appear only when the view shows everything.
- Setting the window to 0 restores the old behaviour.

## References

- ADR-0009 (gate writes at the tool), ADR-0022 (capability registry and effect classes),
  ADR-0012 (one process).
- Spec 101 (`specs/101-audit-polling-reads/`), `docs/deploy.md` (`IP_AUDIT_READ_WINDOW_SEC`).
