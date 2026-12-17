# Tool gateway

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

The tool gateway is the front door for tools. It authenticates callers, forwards calls to upstream tool servers and applies hooks and limits.

## Owner

Gateway.

## Ports

caller auth, upstream (ADR-0070); tool search; hooks

- Caller-auth and upstream ports ([ADR-0070](../../adr/0070-mcp-auth-gateway.md)).
- Tool search port (`lexical`, `embeddings`, `fake` adapters; the embeddings client is `packages/embed-openai`) and the hook port (`fake`, `header-inject`, `deny-args`, `http`; the webhook client is `packages/hook-http`), both off until configured ([spec 178](../../../specs/178-gateway-bundles-search-limits/spec.md)).
- Pass-through tools and plugins ([ADR-0071](../../adr/0071-pass-through-tools.md), [ADR-0117](../../adr/0117-out-of-process-adapter-plugins.md)).

## Built today and planned

State: **Partial**.

An MCP auth gateway with pass-through tools and an audit chain exists. It is closed by default and has a tool policy. It also has tool bundles, optional tool search, request and response hooks and in-memory rate limits (spec 178); what is still missing is a shared rate-limit store and bundle-level OAuth scopes.

- **Package.** The gateway is the workspace package `packages/gateway` (`@infra-plane/gateway`): the
  relay, the tool policy, the upstream registry, the tool-list cache, the pass-through catalog and
  rendering, and its own ports (MCP upstream, caller auth, audit, store). It imports only
  `@infra-plane/contracts`, `zod`, `node:` built-ins and its own files. `scripts/check-boundaries.mjs`
  fails the build on anything else, and a self-test proves the rule fails on a forbidden import.
- **Seam with the app.** The app reaches the gateway only through two ports it declares itself,
  `ToolGatewayPort` (the catalog and one call) and `GatewayAdminPort` (the upstream list and its
  edits), in `packages/core/src/ports/tool-gateway.ts`. The shapes both sides share are zod schemas
  in `packages/contracts`.
- **Role setting.** `IP_ROLE` is `all` (default: one process, the gateway in process), `app` or
  `gateway`. With two containers, the app reaches the gateway through `packages/tool-gateway-http`
  and the service token; see [Roles](../../deploy.md#roles). Both roles use one database and one
  audit chain.
- **Degraded mode.** When the gateway cannot be reached (`gateway.unavailable`), a chat turn runs
  without `ext.*` tools and says so; an approved `ext.call` fails with the code and is not retried.
  Readiness reports the gateway as degraded, never as not ready.
- **Protocol versions.** `/mcp` and `/mcp/gateway/:upstream` serve 2025-era clients (`initialize`)
  and MCP 2026-07-28 clients (stateless, `server/discover`, per-request `_meta`) on the same URLs.
  The gateway checks the new request headers, relays multi round-trip requests through an optional
  guard hook, binds task handles to the caller they were returned to, forces `private` cache
  scope on lists, passes trace context, and probes each upstream's era. See
  [Protocol versions](../../mcp-gateway.md#protocol-versions).

Cards that change this layer:

- TASK-201 (built): the `packages/gateway` package, `IP_ROLE` and the import rule.
- TASK-200 (built): MCP 2026-07-28 on the server and the gateway (spec 175).
- TASK-204 (built): bundles, tool search, hooks and rate limits (spec 178). Bundles are served at
  `/mcp/gateway/bundle/<name>` with `<server>__<tool>` names; hooks can only narrow what Cedar and
  the guard allow; limits are per gateway process. See [Bundles](../../mcp-gateway.md#bundles),
  [Tool search](../../mcp-gateway.md#tool-search), [Hooks](../../mcp-gateway.md#hooks) and
  [Rate limits](../../mcp-gateway.md#rate-limits).
- TASK-200: the MCP 2026-07-28 revision, served beside the 2025 one.
- TASK-215: the gateway container (`IP_ROLE=gateway`).

## Reference pattern

- **What the hosted reference service does:** A managed tool gateway fronts tool servers with auth, search and limits.
- **What infra-plane does:** Infra-plane has an MCP auth gateway today and moves it into its own package. Its own MCP server becomes one upstream.
- **Where they differ:** The gateway can run in the same process first and as its own container later. Degraded mode applies when it is unreachable.
