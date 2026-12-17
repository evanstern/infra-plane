# Feature Specification: MCP 2026-07-28 support on the server and the gateway

**Spec:** 175 · **Card:** TASK-200 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0127 decision 8 (serve both protocol eras side by side); spec 171 (gateway package);
spec 172 (Cedar over tool calls: the gateway decides `tools/call` and filters `tools/list`); spec 077
(gateway relay). The MCP revision 2026-07-28 changelog:
https://modelcontextprotocol.io/specification/2026-07-28/changelog

## Outcome

`/mcp` (infra-plane's own server) and `/mcp/gateway/:upstream` serve 2025-era clients (initialize,
sessions) and 2026-07-28 clients (stateless, `server/discover`, per-request `_meta`) on the same
URLs. The gateway checks the new request headers, relays multi round-trip requests through the guard
hook point, binds task handles to the caller, and passes trace context. The upstream client probes
an upstream's era with `server/discover`.

## Facts from the revision this spec relies on

- No `initialize` handshake and no `Mcp-Session-Id`; each request carries
  `_meta["io.modelcontextprotocol/protocolVersion"]`, `.../clientCapabilities`, and SHOULD carry
  `.../clientInfo`; results SHOULD carry `_meta[".../serverInfo"]`. Version mismatch:
  `UnsupportedProtocolVersionError` (`-32022`).
- `server/discover` MUST be implemented: supported versions, capabilities, identity.
- Streamable HTTP POSTs carry `Mcp-Method` and `Mcp-Name` headers; a mismatch with the body is
  `HeaderMismatchError` (`-32020`).
- All results carry `resultType`: `"complete"` or `"input_required"` (MRTR: `inputRequests` in the
  result; the client retries the original request with `inputResponses`).
- Tasks are an extension (`io.modelcontextprotocol/tasks`): `tasks/get`, `tasks/update`, handles
  may be returned unsolicited.
- `tools/list` and other list results carry `ttlMs` and `cacheScope` (`public` | `private`).
- `ping` and `logging/setLevel` are removed; trace context in `_meta` (`traceparent`, `tracestate`).
Verify each against the current published spec before coding; where the spec text differs, follow
the spec and record the difference in `deviations.md`.

## Decisions

- **D1. Era per request.** A request is 2026-era when its `_meta` names protocol version
  `2026-07-28` (or later known versions), or its method is `server/discover`; otherwise it is
  handled exactly as today (2025 handling, sessions, `initialize`, `ping`). Both eras on the same
  route; no config switch. Unknown future versions get `-32022` with the supported list.
- **D2. Infra-plane's own server (`apps/mcp`).** Move from the hand-built transport to per-request
  handling for 2026-era requests: `server/discover`, stateless `tools/list` (deterministic order,
  `ttlMs` 60000, `cacheScope: "private"` because the list is filtered per caller by policy, spec 172),
  `tools/call` with `resultType: "complete"`, `serverInfo` in result `_meta`. Use the installed
  `@modelcontextprotocol/server` (check whether 2.5.0 or a newer release has 2026-07-28 support; if a
  minor upgrade within the same major provides it, upgrade and record the version; never mix two
  SDK majors). 2025 clients keep working unchanged (the existing MCP golden files must not change).
- **D3. Gateway header check.** For 2026-era POSTs the gateway requires `Mcp-Method` equal to the
  body's `method`, and `Mcp-Name` equal to `params.name` for `tools/call` (and `params.uri` for
  resource reads, if relayed). Missing or different → JSON-RPC error `-32020` HeaderMismatch with
  the shared error envelope `gateway.header_mismatch` in `error.data`, audited as refused.
- **D4. Gateway method allow-list.** 2026-era: `server/discover`, `tools/list`, `tools/call`,
  `tasks/get`, `tasks/update` (when the upstream advertises the tasks extension). Not relayed:
  `subscriptions/listen` (refused with method not allowed, as GET streams are today). 2025-era list
  unchanged.
- **D5. MRTR relay.** An upstream `input_required` result is relayed to the caller unchanged except
  that each `inputRequests` entry's text passes the guard hook: the gateway calls an optional
  `GatewayGuardPort` (declared here if TASK-202 has not landed; no-op when absent) at stage
  `tool_result`; a block replaces the result with an error `guard.blocked`. Each `input_required`
  hop is audited (`outcome: "input_required"`, request kinds, no payload text). The retry with
  `inputResponses` is a normal `tools/call` and is decided by policy again.
- **D6. Task handles bound to the caller.** When an upstream result carries a task handle, the
  gateway records `{handle, upstream, callerKey}` (in the gateway's store, TTL from the result or
  24 h). `tasks/get` / `tasks/update` with a handle not recorded for this caller → refused
  (`gateway.task_not_yours`), audited. The handle string itself is passed through unchanged.
- **D7. Cache fields.** The gateway forces `cacheScope: "private"` on relayed list results (they
  are filtered per caller) and keeps the upstream's `ttlMs`, capped at the gateway tool cache TTL.
- **D8. Trace context.** The gateway and `/mcp` read `traceparent`/`tracestate` from `_meta`
  (and the HTTP header if present), continue that trace in their OTLP spans (ADR-0111), and pass the
  current context to the upstream in `_meta`.
- **D9. Upstream era probe.** `mcp-upstream-http` probes a new or changed upstream once with
  `server/discover`; success → 2026-era requests (stateless, `_meta` per request, headers set);
  method-not-found or a 2025-style error → 2025 handling as today (initialize + session). The result
  is cached on the upstream record (`protocolEra`, `checkedAt`) and shown in Settings' MCP server row.
- **D10. Docs.** `docs/mcp-gateway.md` (or the MCP page that exists) gains a "Protocol versions"
  section; the tool-gateway layer page's "Built today" line.

## Success criteria

- **SC1.** Tests drive `/mcp` and the gateway with a 2025 client flow (initialize, session,
  tools/list, tools/call) and a 2026-07-28 flow (server/discover, stateless tools/list and
  tools/call with `_meta`), both green; MCP golden files unchanged. (AC #1)
- **SC2.** A 2026 POST with `Mcp-Method` or `Mcp-Name` not matching the body gets `-32020`. (AC #2)
- **SC3.** A fake upstream returning `input_required` is relayed, the hop audited, the retry
  decided by policy, and a guard-port block replaces it. (AC #3)
- **SC4.** A task handle returned to caller A is refused for caller B on `tasks/get`. (AC #4)
- **SC5.** The upstream probe picks the right era against fake 2025 and 2026 upstreams.

## Out of scope

`subscriptions/listen`, tool bundles and search (TASK-204), OAuth callers (TASK-205).
