# Tool gateway layer

One of the eleven agent-platform layers in ADR-0127. This page says what the hosted reference
service does, what infra-plane does, and where they differ, so you can map infra-plane to designs
you already know.

## Reference pattern

A hosted agent platform puts one tool gateway between agents and the tools they call. The gateway
registers tool servers, authenticates the caller, decides which tools the caller may use, relays the
call and records it. Agents never hold the tool server's credentials.

## What infra-plane does

The MCP auth gateway relays an agent's MCP calls to internal MCP servers. The caller is an agent key.
Each server has a tool policy (read-only hints, an allow list, or all tools). Every relayed message
writes one hash-only audit entry. The same gateway offers the servers' tools to the operator's
assistant and to agents as `ext.<server>.<tool>` pass-through tools, and `change` tools run only
through a plan an operator approves (ADR-0070, ADR-0071, `docs/mcp-gateway.md`).

## Built today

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

## Where it differs

- A hosted gateway is a managed service. Here it is a package that runs in the app's process or in
  a second container of the same image, so there is no separate product to buy or operate.
- Policy decisions here are per server and per tool name. Per-tool-argument policy, a guard on tool
  results and delegated identity are later work (ADR-0127, stage 3).
- A separate audit chain for the gateway is not built yet: both roles write the one chain.
