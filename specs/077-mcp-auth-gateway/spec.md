# Feature Specification: MCP auth gateway for internal MCP servers

**Feature Branch**: `claude/project-thread-7hqide` (task TASK-73)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-73, wave 3 lane D (runbook `docs/design/product-build-sweep-wave-3-runbook.md`).
Outcome: internal MCP servers that have no auth of their own are reachable only through
infra-plane, which authenticates and audits every call. It builds on:

- the MCP endpoint at `/mcp` (spec 037; agent keys checked by `requireBearerAuth`);
- agent keys (ADR-0008, `packages/core/src/app/agent-keys.ts`) and their tool sets;
- the audit log and the record store;
- configuration layering (ADR-0043): a config file is the baseline, app records override it;
- product design (TASK-96): Settings lists the MCP servers behind the gateway, their calls show
  on the Audit page (`docs/design/product/SPEC.md` §12, §14.5).

## Operator answers

- **Caller auth, first adapter: agent keys, OIDC later** (decision card, 2026-12-12 05:56Z,
  W3-OC-2). The first adapter checks infra-plane's agent keys; an OIDC access-token adapter
  (Authelia) is a later adapter behind the same port.
- **Already decided:** pass-through tools (re-exporting upstream tools inside infra-plane's own
  tool set, MCP consumption level 3) are TASK-102, which depends on this card (SPEC.md, operator
  decision 5). So this card is the **proxy only**; it does not re-export tools under the gate.
- **Standing rule (2026-12-11/12):** no single vendor or transport is assumed. Every integration
  is a port with pluggable adapters, configuration documented well enough for an AI-guided setup.

## Decisions this spec makes

- **D1. Two ports.**
  - `GatewayCallerAuthPort` answers "who is this caller and which upstreams may it reach".
    First adapter: agent keys (`caller-auth-agent-keys`, in core). A later adapter may check
    OIDC access tokens; the port takes the raw `Authorization` header and returns a caller or a
    refusal code, so a token adapter fits without change.
  - `McpUpstreamPort` sends one JSON-RPC message to one upstream and returns its reply.
    Adapters: `mcp-upstream-http` (Streamable HTTP, JSON or SSE replies) and
    `mcp-upstream-fake` (in-process, for tests and the demo). A stdio adapter is out of scope.
- **D2. Route.** `ALL /mcp/gateway/:upstream`. It speaks Streamable HTTP to the caller and
  relays to the named upstream. It is a separate route from `/mcp`, so infra-plane's own tools
  and the proxied ones never mix (mixing is TASK-102).
- **D3. Upstream registry.** An `mcp-upstream` record per server:
  `name` (slug, unique), `url`, `transport` (`http`; open enum), `enabled`, `description`,
  optional `headers` as `{name, valueRef}` where `valueRef` is `{kind: "env", name}` (the
  TASK-125 pattern: the app stores the env var's name, never a value), `timeoutMs`, and a tool
  policy (D5). Baseline from `IP_MCP_UPSTREAMS_FILE` (YAML or JSON); app records override per
  field and can disable a file entry but not delete it (ADR-0043). `IP_MCP_UPSTREAMS=fake`
  wires the fake upstream with a demo server.
- **D4. Who may reach what.** An agent key gains an optional `upstreams` list (names, or `*`).
  No list means no upstream: the gateway is closed by default. A key may reach only enabled
  upstreams it lists. A session cookie without a bearer is refused (as `/mcp` does).
- **D5. Tool policy per upstream.** Upstream tools have no effect class, so the gateway gates on
  what it can see:
  - `allowList` (default, with an empty `allowTools`): only tools named in `allowTools`, so a
    newly added upstream exposes no callable tools until the operator names them. A server's own
    `readOnlyHint` is not believed (docs/design/assistant/capabilities.md). Operator decision
    pending: card 2026-12-12 ~08:15Z, recommended option.
  - `readOnly` (explicit opt-in, "Trust the server's read-only marks"): `tools/call` is allowed
    only for tools whose `tools/list` entry says `readOnlyHint: true`, plus any tool named in
    `allowTools`.
  - `all`: every tool (shown with a warning badge in Settings).
  `tools/list` replies are filtered to the tools the policy allows, so a caller never sees a
  tool it cannot call. The gateway caches each upstream's `tools/list` for 60 s to decide.
- **D6. What passes through.** `initialize`, `notifications/initialized`, `ping`, `tools/list`,
  `tools/call`, `resources/list`, `resources/read`, `prompts/list`, `prompts/get`. Any other
  method is refused with JSON-RPC error `-32601` and audited. Upstream-initiated requests
  (sampling, elicitation) are not relayed in this card.
- **D7. Audit.** Every relayed message writes one audit entry: actor (key id and name),
  `gateway.<method>`, upstream name, tool or resource name when there is one, outcome
  (`allowed` then `succeeded`, `refused` with a code, or `failed`), and duration. Arguments and
  results are **not** stored; a SHA-256 of the arguments is, so repeated calls can be matched.
  The Audit page gains a "Gateway" filter.
- **D8. Errors.** New registry codes: `gateway.unknown_upstream`, `gateway.upstream_disabled`,
  `gateway.not_allowed` (key may not reach the upstream), `gateway.tool_not_allowed`,
  `gateway.method_not_allowed`, `gateway.upstream_unreachable`, `gateway.upstream_timeout`,
  `gateway.upstream_error`. Refusals before the upstream is contacted return HTTP 401/403/404
  with the error envelope; refusals inside JSON-RPC return a JSON-RPC error whose `data`
  carries the envelope.
- **D9. Settings → MCP servers.** List (name, URL, enabled, policy, tool count, last check),
  add/edit/disable, and "Check" (runs `initialize` + `tools/list` and shows each tool with its
  annotations and whether the policy allows it). The agent-key form gains the upstreams field.
  Header values are shown as env-var names with a "set / missing" mark, never a value.
- **D10. Operations.** `gateway_upstreams_list` (read) joins the default tool set, so the
  assistant can answer "what MCP servers are behind the gateway". Edits are operator-only
  (`OPERATOR_ONLY_OPERATIONS`), like inbox writes.
- **D11. Demo and tests.** The fake upstream exposes three tools (`echo` read-only, `stats`
  read-only, `restart_thing` not read-only) and one resource. Demo control port 9508 (9503
  alerts, 9504 storage, 9505 mount, 9506 logs, 9507 expiry watch) lets e2e make the upstream slow or down. A
  contract suite for `McpUpstreamPort` runs against the fake and against the HTTP adapter with
  a fixture MCP server.
- **D12. ADR-0070** records D1, D2, D4, D5 and D7.

## User Scenarios & Testing

### User Story 1: An agent reaches an internal MCP server through infra-plane (P1)

An operator registers an internal MCP server and lets one agent key reach it. The agent connects
to `/mcp/gateway/<name>` with its key, lists tools and calls a read-only one.

**Acceptance**

1. Given an enabled upstream and a key whose `upstreams` lists it, when the agent sends
   `initialize`, `tools/list` and a `tools/call` for a tool named in `allowTools`, then each reply is the
   upstream's, and the Audit page shows three gateway entries under that key.
2. Given the same key, when it calls `restart_thing` (not in `allowTools`), then
   the call is refused with `gateway.tool_not_allowed`, the upstream never sees it, and the
   refusal is audited. `tools/list` did not show `restart_thing`.
3. Given a key without that upstream, any request is refused with `gateway.not_allowed`, 403.
4. Given no bearer, 401; a session cookie alone is refused too.

### User Story 2: The operator manages servers in Settings (P1)

**Acceptance**

1. Adding a server with a URL and pressing Check shows its tools with read-only marks and
   which ones the policy allows.
2. A server from `IP_MCP_UPSTREAMS_FILE` shows as "from config"; the operator can change its
   policy or disable it, and Reset returns it to the file's values.
3. A header whose env var is missing shows "missing" and Check reports it before connecting.

### User Story 3: An upstream is down or slow (P2)

**Acceptance**

1. With the upstream down, a call returns `gateway.upstream_unreachable` within the timeout,
   audited as `failed`.
2. With the upstream slower than `timeoutMs`, `gateway.upstream_timeout`.

### Edge cases

- Upstream returns SSE: the gateway relays the final JSON-RPC response; progress
  notifications are dropped in this card.
- Two upstreams with names differing only in case: names are lowercase slugs, so refused.
- A file entry and an app record disagree on URL: the app record wins (ADR-0043).
- An upstream changes a tool's `readOnlyHint` to false: the 60 s cache expires and later calls
  are refused.

## Requirements

- **FR-1** The gateway relays only the methods in D6, to enabled upstreams, for callers the
  caller-auth port accepts and whose key lists the upstream.
- **FR-2** Every relayed or refused message is audited as in D7, without arguments or results.
- **FR-3** Tool calls obey the upstream's policy (D5); `tools/list` is filtered to match.
- **FR-4** Upstreams come from the config file and app records, layered per ADR-0043.
- **FR-5** Secrets for upstream headers are referenced by env-var name only.
- **FR-6** Both ports have fakes and contract suites; CI never needs a real upstream.
- **FR-7** `docs/mcp-gateway.md` documents config, the file format, policies, key scoping and an
  AI-guided setup checklist.

## Success Criteria

- An agent key reaches a fake upstream end to end in e2e, and the calls appear on the Audit page.
- A tool not named in `allowTools` is refused by default and allowed once named; a new upstream with the default policy lists no tools.
- No upstream is reachable without a key that lists it.

## Assumptions

- Internal MCP servers speak Streamable HTTP. stdio servers need a later adapter (or a
  stdio-to-HTTP bridge run by the operator).
- Network isolation of the upstreams (only infra-plane can reach them) is the deployment's job,
  documented in `docs/mcp-gateway.md`; infra-plane does not enforce it.
- Live use against Evan's real MCP servers needs his go-ahead (W3-OC-3).
