# Implementation Plan: MCP auth gateway

**Spec**: [spec.md](spec.md). Task TASK-73, spec 077. Decision record: ADR-0070.

## Summary

A second MCP route, `ALL /mcp/gateway/:upstream`, that authenticates the caller, checks that its
key lists the upstream, applies the upstream's tool policy and relays one JSON-RPC message to the
upstream, auditing every message without arguments or results. Two ports (caller auth, upstream),
an `mcp-upstream` record type layered over a config file (ADR-0043), Settings → MCP servers, an
Audit "Gateway" filter and a read operation for the assistant. Proxy only; re-exporting upstream
tools is TASK-102.

## Technical context

- **Language/stack**: TypeScript, Hono, the MCP SDK already used by `apps/mcp`. No new external
  dependencies: the HTTP adapter uses `fetch`, the file is parsed with `yaml` (already in
  `apps/server`). The lockfile gains workspace links only.
- **Storage**: `mcp-upstream` records in the record store (compare-and-set; a reset is a
  tombstone because the store has no delete, as for `host-access`).
- **Testing**: vitest unit tests, a contract suite per port, an HTTP adapter test against a fixture
  MCP server (`node:http`), Playwright e2e (`e2e/mcp-gateway.spec.ts`).

## Patterns to follow (grounded in the code)

| Need | Pattern |
| --- | --- |
| Bearer check, key id in `authInfo`, session cookie refusal | `apps/mcp/src/server.ts` (`createMcpHandler`, `requireBearerAuth`) |
| Agent keys | `packages/core/src/app/agent-keys.ts` (record `agent-key`; `toolSet` is an optional field that reads as null on old records, so `upstreams` follows it and reads as `[]`) |
| Layered config, per-field source, tombstone reset, env-name references | `packages/core/src/app/hygiene/host-access.ts`, `packages/contracts/src/host-access.ts` (TASK-125, ADR-0043) |
| Operations: `record` effect with preview, inverse and compare-and-set | `packages/core/src/app/operations/host-access.ts`; registry in `operations/index.ts`; `DEFAULT_AGENT_TOOL_SET`, `OPERATOR_ONLY_OPERATIONS` and `portFeatures` in `operations/tool-sets.ts` |
| Audit | `packages/core/src/app/audit-service.ts`; surfaces and filters in `packages/contracts/src/audit.ts`, `surface-views.ts` (`parseAuditQuery`), web `routes/audit.tsx` |
| Error registry | `packages/contracts/src/errors.ts` (+ `GateErrorCode` in `domain/plan.ts`, tests in `contracts/test/errors.test.ts`) |
| Record types | `RecordType` in `ports/record-store.ts`, `apps/server/src/record-types.ts`, `startup-checks.ts` |
| Port, fake with demo control port, contract suite, pure-adapter boundary | `packages/logs-fake`, `packages/logs-loki`, `packages/core/test/contract/log-query.contract.ts`, `scripts/check-boundaries.mjs`, control port 9506 in `apps/server/src/index.ts` and `deploy/compose.demo.yaml` |
| File config parsing and problems list | `readLogsFile` and `readHygieneTargets` in `apps/server/src/config.ts` (this one accepts YAML as well as JSON, as `IP_DESIRED_STATE` files do) |
| Settings section, form, test button | `apps/web/app/components/settings/host-access-section.tsx`, `host-access-form.tsx`, `lib/host-access.ts`, `lib/api.ts` |
| API routes with `audited` | `apps/api/src/api/host-access.ts` |

## Design

### Ports (core)

- `GatewayCallerAuthPort.authenticate(authorization)` returns `{ok: true, caller: {id, name, upstreams}}`
  or `{ok: false, reason: "missing" | "invalid"}`. The first adapter, `createAgentKeyCallerAuth`
  (core, `app/gateway/caller-auth-agent-keys.ts`), parses `Bearer <key>` and calls
  `AgentKeyService.verify`.
- `McpUpstreamPort.send(target, message, options)` sends one JSON-RPC message and returns
  `{kind: "response", message, sessionId?}` or `{kind: "accepted"}` (202, for notifications). It
  throws `McpUpstreamError` with `code` `unreachable`, `timeout` or `error` (a safe message, no
  header values). `target` is `{name, url, headers: Record<string,string>, timeoutMs}`: resolved
  header values pass through here and only here.
- Contract suites: `gatewayCallerAuthContract`, `mcpUpstreamContract` in
  `packages/core/test/contract/`.

### Packages

- `packages/mcp-upstream-http`: `fetch` with an `AbortController` deadline; JSON or SSE replies (the
  response whose `id` matches wins; notifications and other events are dropped); `Mcp-Session-Id`
  and `MCP-Protocol-Version` pass through.
- `packages/mcp-upstream-fake`: in-process demo server (tools `echo`, `stats`, `restart_thing`;
  resource `demo://notes`), `setDown`, `setDelayMs`, a call log, and a control server (port 9508).
  Addressed by URL host: `demo.example.internal` is the demo server; any other host is unreachable.

### Core (`packages/core/src/app/gateway/`)

- `upstreams.ts`: `GatewayUpstreamService` (layering file baseline plus `mcp-upstream` records,
  per-field source, `list/get/set/disable/enable/reset`, `check`, `lastCheck` kept in memory).
- `policy.ts`: pure tool policy (`allowList` default, `readOnly`, `all`), the tool cache with a 60 s TTL
  on an injected clock, `filterTools`.
- `relay.ts`: `createGateway`: `handle({authorization, hasSessionCookie, upstream, body, headers})`
  returns `{status, headers, body}`. Order: bearer (401) → key lists upstream (403, so a key never
  learns whether an upstream exists) → upstream exists (404) → enabled (404) → body is one JSON-RPC
  message (-32600) → method allow-list (-32601) → policy for `tools/call` → send → filter
  `tools/list`. Writes one audit entry per message.
- Operations: `gateway_upstreams_list` (read, in the default tool set), and operator-only
  `gateway_upstream_set`, `_disable`, `_enable`, `_reset` (record writes with preview and inverse).

### Audit

A new surface `gateway` and a `surface` filter (exact match on the record's top-level field, as for
`outcome`). An entry has tool `gateway.<method>`, target `{upstream, tool|resource|prompt, durationMs}`,
args `{argsSha256}`, outcome and, on refusal or failure, the error code as `reason`. See
`deviations.md` for the one-entry-per-message reading of D7.

### Contracts

`packages/contracts/src/mcp-gateway.ts` (name slug, policy enum, header reference, fields, view
with per-field sources and header status, list, put/version requests, check result, file schema),
`agent-keys.ts` (`upstreams`), `errors.ts` (eight `gateway.*` codes from D8 plus
`mcp_upstream.conflict|not_found|read_only|invalid` for the settings API), `audit.ts`.

### Server and API

- `apps/server/src/gateway-wiring.ts` builds the service (adapters by transport, baseline, env reader).
- `config.ts`: `IP_MCP_UPSTREAMS_FILE` (YAML or JSON; a bare list or `{upstreams: [...]}`),
  `IP_MCP_UPSTREAMS=fake` (refused in production, not with a file), `IP_MCP_UPSTREAMS_CONTROL_PORT`.
- `apps/mcp/src/gateway.ts`: the Hono handler `createGatewayHandler(services, {sessionCookieName})`,
  mounted as `app.all("/mcp/gateway/:upstream", ...)`.
- `apps/api/src/api/mcp-upstreams.ts`: `GET /api/mcp-upstreams`, `PUT /:name`,
  `POST /:name/disable|enable|check`, `DELETE /:name` (reset). Agent keys API takes `upstreams`.

### Web

Settings → MCP servers (`components/settings/mcp-servers-section.tsx`, form, `lib/mcp-upstreams.ts`):
list (name, URL, enabled, policy with a warning badge for `all`, tool count, last check, source),
add/edit/disable/reset, Check with a tool table. Agent keys page: an "Upstreams" field and column.
Audit page: a "Gateway" filter.

## Rules

- No real hostnames, tokens or IPs; `example.internal` placeholders.
- Header values are never stored, returned, logged or audited: env-var names only.
- Never hand-edit `backlog/`.
- Live use against real MCP servers needs the operator's go-ahead (W3-OC-3): nothing here calls one.
