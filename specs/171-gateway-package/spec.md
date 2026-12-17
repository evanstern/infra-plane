# Feature Specification: Gateway package, role setting and import rule

**Spec:** 171 · **Card:** TASK-201 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0127 (Accepted) decisions 1, 3, 4 (stage 2) and 7; runbook
`docs/design/agent-platform-build-sweep-runbook.md`. Builds on spec 077 (MCP auth gateway, ADR-0070)
and spec 078 (pass-through tools, ADR-0071).

## Outcome

Today's MCP gateway (`packages/core/src/app/gateway/*`, the `McpUpstreamPort` and
`GatewayCallerAuthPort`) moves into a new workspace package `packages/gateway`
(`@infra-plane/gateway`). It still runs in the same process by default. One image gains a role
setting so it can also run as two containers. CI enforces that the gateway never imports core code.
When the gateway can't be reached, chat still answers from knowledge and says tools are unavailable.

Nothing changes for a user of the default deployment: same routes, same records, same audit rows,
same error codes.

## Decisions this spec makes

- **D1. What moves.** Into `packages/gateway/src/`: `relay.ts`, `policy.ts`, `client.ts`,
  `tool-cache.ts`, `ext.ts` (the catalog half), `upstreams.ts`, and the two ports
  (`ports/mcp-upstream.ts`, `ports/gateway-caller-auth.ts`). `mcp-upstream-fake` and
  `mcp-upstream-http` import their port from `@infra-plane/gateway`, not core.
- **D2. What stays in core.** Plans, the `ext` action family (`gate-ext.ts`), the `ext.*` chat
  operations (`operations/ext.ts`) and the `gateway.*` admin operations (`operations/gateway.ts`).
  Core reaches the gateway only through two ports it declares itself, in
  `packages/core/src/ports/tool-gateway.ts`:
  - `ToolGatewayPort` — `extCatalog()` and `callExt(request)` (today's `GatewayService` methods).
  - `GatewayAdminPort` — the upstream list, set, enable, disable and reset calls that
    `operations/gateway.ts` uses today.
  The gateway's service objects satisfy both ports structurally. Core never imports
  `@infra-plane/gateway` (the existing boundary rule already forbids it).
- **D3. Shared shapes live in contracts.** Any type both sides need (`ExtCatalog`, `ExtCallRequest`,
  `ExtCallOutcome`, `ExtRendered`, `Actor`, upstream records, error codes) is a zod schema plus
  inferred type in `packages/contracts`. Where a type is core-domain today (for example `Actor` in
  `domain/audit.ts`), the contracts version is the source and core re-exports or aliases it.
- **D4. The gateway's own ports for what it borrowed from core.** In `packages/gateway/src/ports/`:
  - `GatewayAuditPort` — `record(event)`, the subset of core's `AuditService` the relay uses.
  - `GatewayStorePort` — the subset of core's `RecordStorePort` that `upstreams.ts` uses, declared
    by the gateway. Core's store satisfies it structurally; no adapter code changes.
  - `GatewayError` with a contracts `ErrorCode` replaces `GateError` inside the gateway; core's
    admin operations map it to `GateError` with the same code.
  - Pure helpers (`canonicalJson`, `isPortError`-style checks) used by the gateway are copied into
    `packages/gateway/src/util/` with a unit test pinning byte-identical output to core's version for
    a fixed set of inputs (the audit hash must not change).
  In stage 2 both roles write to the one audit chain through `GatewayAuditPort`; a separate chain is
  TASK-215.
- **D5. Caller auth adapter.** `createAgentKeyCallerAuth` moves out of core into
  `apps/server/src/gateway-caller-auth.ts`: it adapts core's `AgentKeyService` to the gateway's port.
  Only the app layer knows both.
- **D6. `IP_ROLE`.** Config key `IP_ROLE` = `all` (default) | `app` | `gateway`, zod-checked at start;
  a bad value fails start naming `docs/deploy.md#roles`.
  - `all` — as today. `ToolGatewayPort` is the in-process gateway.
  - `gateway` — serves only `ALL /mcp/gateway/:upstream`, the internal routes below, `/healthz` and
    readiness. No UI, no `/api`, no OIDC, no `/mcp`, no schedulers. It needs the database (records,
    agent keys, audit) and `IP_MCP_UPSTREAMS*` settings.
  - `app` — everything except `/mcp/gateway/:upstream`. `ToolGatewayPort` is an HTTP adapter to
    `IP_GATEWAY_URL` (required in this role; start fails naming the doc page if missing).
    `GatewayAdminPort` is the gateway package's upstream service built in-process over the shared
    store (it is a library; the records are shared in stage 2).
- **D7. Internal routes (role `gateway` and `all`).** `POST /gateway/internal/ext/catalog` and
  `POST /gateway/internal/ext/call`, JSON bodies validated by the contracts schemas, authenticated
  by a bearer service token read from the env var named by `IP_GATEWAY_TOKEN_ENV` (default
  `IP_GATEWAY_TOKEN`; value never logged or stored). Missing or wrong token: 401 envelope
  `gateway.not_allowed`. In role `all` the routes exist only when the token is set. The HTTP
  adapter lives in a new package `packages/tool-gateway-http` (fake-friendly: it takes a `fetch`).
- **D8. Degraded mode (ADR-0127 decision 7).** A new contracts error code
  `gateway.unavailable` ("The tool gateway can't be reached right now."). The HTTP adapter maps a
  connection failure, timeout (default 10 s, `IP_GATEWAY_TIMEOUT_MS`) or 5xx to it.
  - Chat: when `extCatalog()` fails with `gateway.unavailable`, the turn runs without `ext.*` tools,
    answers from knowledge sources and core tools, and the assistant message carries the notice
    "Tools from MCP servers are unavailable right now." (the existing notice/part mechanism the chat
    uses for other degraded sources; do not invent a new UI).
  - Apply: `ext.call` failing with `gateway.unavailable` fails that run with the code. Nothing is
    retried as a write.
  - Readiness in role `app` reports the gateway as degraded, never as not-ready.
- **D9. The import rule (ADR-0127 decision 3).** `scripts/check-boundaries.mjs` gains a gateway
  section: `packages/gateway` may declare and import only `@infra-plane/contracts`, `zod`, `node:*`
  built-ins and its own relative files (dev-only `@infra-plane/config` and `vitest` are exempt as
  for core). `@modelcontextprotocol/*` is not needed by the relay today; if it is, the rule names
  it explicitly. A fixture-based test under `scripts/` proves the rule fails on a forbidden import.
- **D10. Docs.** `docs/deploy.md` gets a "Roles" section (anchor `#roles`): the three values, a
  copy-paste compose example running one image as two services (`app` and `gateway`) with
  `IP_GATEWAY_URL` and the token, and how to verify (gateway route answers on the gateway
  container, 404 on the app container; chat with the gateway stopped shows the notice).
  `docs/architecture/layers/tool-gateway.md` "Built today" names the package and the role setting.

## Success criteria

- **SC1.** `packages/gateway` holds caller auth port, upstreams, relay, policy and gateway audit
  calls; core has no `app/gateway/` directory. (AC #1)
- **SC2.** Server tests start the app with `IP_ROLE` = `all`, `app` (with a fake gateway URL served
  by a test gateway) and `gateway`, and each serves its half and 404s the other half. (AC #2)
- **SC3.** `pnpm boundaries` fails on a fixture that imports `@infra-plane/core` from the gateway and
  passes on the real tree. CI runs it (it is already in `pnpm check`). (AC #3)
- **SC4.** With `ToolGatewayPort` failing `gateway.unavailable`, a chat turn answers from a fake
  knowledge source and carries the notice; an `ext.call` apply fails with the code and is not
  retried. (AC #4)
- **SC5.** All existing gateway, ext and spec 077/078 tests pass unchanged except import paths;
  audit hashes for a fixed gateway call are byte-identical before and after.

## Out of scope

Separate audit chain, gateway container as the default deployment, any new gateway feature
(guard, Cedar per tool, bundles, MCP 2026-07-28): TASK-200 to TASK-205 and TASK-215.
