# Deviations and judgment calls (spec 079)

None reopens D1-D7. Each is a call the spec left open.

- `AgentRuntimeService` gains `check(id)` (and the list view carries each runtime's capabilities). D1 forbids a port change and FR-2 forbids a change to the run service; the runtime service is the Settings surface, not the run service, and `check` uses an optional adapter `probe()` (Hermes already has one), so the port is unchanged.
- The configured runtime is a record named `paperclip` / `openclaw`, added at start-up like the demo's `demo-agent`; its API key variable name is stored (`IP_PAPERCLIP_API_KEY` / `IP_OPENCLAW_TOKEN`), never a value.
- Paperclip's company, project and agent come from config, not the record, so a record added by hand in Settings with kind `paperclip` still uses the configured ids. One configured runtime stays the rule.
- `IP_PAPERCLIP_FIXTURE_PORT` (new, development only) starts the built-in fixture server in the app process, so the e2e stack can select Paperclip without a second container. It is not part of the spec's variable list; production refuses it.
- The e2e for Paperclip is a second pass on a stack started with `deploy/compose.paperclip.yaml`; `e2e/paperclip.spec.ts` skips itself on the fake-runtime stack, and the fake-runtime specs stay as they are.
- OpenClaw sends a shared token only (no device identity). A gateway that requires device pairing is a live-run finding.
- Paperclip `in_review` maps to `input-required` (waiting on a human), with `blocked`.
- Paperclip's idempotency key is stored as a key-value label on the issue (`kvLabels`, documented), and looked up with the documented `kvLabel` list filter.
