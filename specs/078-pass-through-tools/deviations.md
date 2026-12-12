# Deviations and judgment calls (spec 078)

None reopens D1-D11. Each is a call the spec left open.

- Audit: the gateway entry keeps top-level surface `gateway` (so the Audit filter works); the
  target adds `surface` (`assistant` or `mcp`), `operation` and `planId`.
- Text results use the existing `log` display kind; no new display kind (ADR-0024 unchanged).
  `OperationDisplay.kindFor(result)` picks table or text. The server requests the display for ext
  read results itself, so the model need not call `show`.
- Change tools: the operation's effect is `change` but its `run` only proposes the `ext.call` plan.
  Chat's refusal of change tools is lifted for ext operations. `plan_change` refuses `ext.call`.
- Plans apply by whoever applies an approved plan (not operator-only); the audit actor on apply is
  the plan's requester. No blast radius (`RISKY_ACTIONS["ext.call"]` is false).
- Key tool sets: the key's `toolSet` string becomes `agent.default+ext:demo[+ext:other]`; a key
  needs the entry and the server in `upstreams`. The default tool set is unchanged.
- The demo upstream's `allowTools` gains `restart_thing` (D2 needs the policy to allow it). The
  fake `stats` returns flat rows so it renders as a table. Gateway story 1 uses an unlisted tool
  (`wipe_thing`) for the refusal; the shared contract suite fixes the fake at three tools.
- The ext plan family uses its own JSON-Schema subset validator (no ajv in core, no new deps).
- Settings writes `offered` merged with the app record's other overrides (the PUT replaces the
  record); the existing Allow button got the same fix.
- In-process calls send no `initialize`, so an upstream that requires a session is not supported.
- The gate reaches the gateway through a late-bound holder because the gate is built first.
