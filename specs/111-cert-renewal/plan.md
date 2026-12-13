# Plan: spec 111 (TASK-133)

- **D1.** Port + contract suite in core; `packages/cert-renewal-command` and
  `packages/cert-renewal-fake` (or the fake inside `expiry-fake`, if that keeps boundaries simpler;
  record the choice).
- **D2.** Find spec 119's host command execution (grep `host.command`, `runbook` account) and reuse
  its SSH runner; do not add a second one.
- **D3.** Gate family `cert` (copy a recent family such as `housekeeping`/`host.patch`/`host.command`);
  expiry service gains `recheck(itemKey)` if it has none.
- **D4.** Inbox expiry kinds offer the plan when `targets()` covers the item; web expiry page
  button.
- **D5.** Config, wiring, operation, demo, goldens.
- **D6.** ADR-0094; docs.
