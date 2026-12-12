---

number: 0070
title: MCP auth gateway, two ports, a separate route, closed by default, a tool policy and a hash-only audit
date: 2026-12-12
status: Accepted
tags: [architecture, mcp, security, audit, ports]
---

# ADR-0070: MCP auth gateway, two ports, a separate route, closed by default, a tool policy and a hash-only audit

## Context

Internal MCP servers often have no authentication of their own. Operators want agents to use them
without putting them on a network anyone can reach. Infra-plane already authenticates agents (agent
keys, ADR-0013), gates and audits its own tools (ADR-0009, ADR-0022) and has an MCP endpoint at
`/mcp` (spec 037). Spec 077 (TASK-73) makes infra-plane the front door of those servers. The
operator chose agent keys first and OIDC access tokens later (W3-OC-2), and fixed the card as a
proxy only: re-exporting upstream tools inside infra-plane's own tool set is TASK-102. The standing
rule is that no vendor or transport is assumed: each integration is a port with adapters.

## Decision

1. **Two ports (ADR-0005).** `GatewayCallerAuthPort` takes the raw `Authorization` header and
   returns a caller (id, name, the upstreams it may reach) or a refusal, so an OIDC token adapter
   fits later without change; the first adapter checks agent keys and lives in the core.
   `McpUpstreamPort` sends one JSON-RPC message to one upstream and returns its reply or
   "accepted"; adapters are Streamable HTTP (JSON or SSE replies) and an in-process fake. stdio
   is out of scope.
2. **A separate route.** `ALL /mcp/gateway/:upstream` speaks Streamable HTTP to the caller and
   relays to the named upstream. It never shares a server with `/mcp`, so infra-plane's own tools
   and proxied ones cannot mix; mixing is TASK-102.
3. **Closed by default.** A key reaches only the enabled upstreams its `upstreams` field lists (or
   `*`). No list means none. A session cookie without a bearer is refused, as on `/mcp`. A key that
   does not list an upstream gets the same refusal whether or not the upstream exists.
4. **A tool policy per upstream.** Upstream tools carry no effect class, so the gateway gates on
   what it can see: `allowList` (default; only `allowTools`, empty until the operator names tools),
   `readOnly` (opt-in; only tools whose `tools/list` entry says `readOnlyHint: true`, plus
   `allowTools`) or `all`. A server's own `readOnlyHint` is not believed by default
   (docs/design/assistant/capabilities.md). `tools/list`
   replies are filtered to what a caller may call. A 60 s cache of each upstream's tool list
   decides, so a changed hint takes effect within a minute. Only the methods `initialize`,
   `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `resources/list`,
   `resources/read`, `prompts/list` and `prompts/get` pass; any other is refused with `-32601`.
5. **Upstreams are layered config (ADR-0043).** An `mcp-upstream` record per server overlays a file
   (`IP_MCP_UPSTREAMS_FILE`, YAML or JSON). Header values are env-var names only; the gateway reads
   the value when it calls the upstream and no view, error, log line or audit entry holds one.
6. **Every message is audited, and only a hash of its arguments.** One entry per message: the
   key, `gateway.<method>`, the upstream, the tool or resource name, the outcome, the duration, and
   the SHA-256 of the arguments so repeated calls can be matched. Arguments and results are never
   stored, because upstream data and arguments can hold secrets. The Audit page filters on the
   `gateway` surface.
7. **Network isolation is the deployment's job.** The gateway authenticates and audits; it cannot
   make an upstream unreachable by other routes. `docs/mcp-gateway.md` says how.

## Consequences

- An agent with a key can use an internal tool server without that server holding credentials, and
  the operator sees every call; a call's arguments are not recoverable from the log, only matchable.
- A newly added upstream exposes no callable tools until the operator names them in `allowTools`;
  trusting the server's `readOnlyHint` (`readOnly`) or `all` are explicit opt-ins.
- Progress notifications and server-initiated requests (sampling, elicitation) are dropped; a
  stateful upstream sees one HTTP request per message. A later card can lift either.
- An OIDC token adapter, a stdio adapter and pass-through tools (TASK-102) are new adapters or
  consumers of the same ports, not changes to them.
- The gateway's own error codes and the `gateway` audit surface join the contracts registry.

## References

- Spec 077 (`specs/077-mcp-auth-gateway`), TASK-73; ADR-0005, ADR-0009, ADR-0013, ADR-0022, ADR-0043.
- MCP Streamable HTTP transport specification.
