# Implementation Plan: Gateway package, role setting and import rule

**Spec:** 171 · **Card:** TASK-201 · **Needs:** TASK-195 (ADR-0127 Accepted)

| Layer        | Where                                                                    | Change                                                                                         |
| ------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Contracts    | `packages/contracts/src/mcp-gateway.ts`, `errors.ts`, `actor.ts`          | ext catalog / call schemas, `gateway.unavailable`, Actor as the shared source (D3, D8)         |
| Gateway pkg  | `packages/gateway/` (new; package.json, tsconfig, vitest config like a sibling package) | moved relay, policy, client, tool-cache, ext catalog, upstreams; ports incl. `GatewayAuditPort`, `GatewayStorePort`; `GatewayError`; util copies (D1, D4) |
| Core         | `packages/core/src/ports/tool-gateway.ts`; `gate-ext.ts`; `operations/ext.ts`, `operations/gateway.ts`, `operations/types.ts`; `index.ts` | `ToolGatewayPort`, `GatewayAdminPort`; remove `app/gateway/`; degraded chat path (D2, D8) |
| Adapters     | `packages/mcp-upstream-fake`, `packages/mcp-upstream-http`               | import the port from `@infra-plane/gateway`                                                     |
| HTTP adapter | `packages/tool-gateway-http/` (new)                                       | `ToolGatewayPort` over the internal routes, injected `fetch`, timeout, error mapping (D7, D8)   |
| Server       | `apps/server/src/config.ts`, `gateway-wiring.ts`, `gateway-caller-auth.ts` (new), `app.ts`, `index.ts`, `dev.ts`, `readiness.ts`, `env.ts`; `apps/api/src/env.ts` | `IP_ROLE`, role-based mounting, internal routes, wiring by role (D5–D7)                          |
| Boundaries   | `scripts/check-boundaries.mjs` + fixture test                             | gateway import rule (D9)                                                                         |
| Docs         | `docs/deploy.md#roles`, `docs/architecture/layers/tool-gateway.md`, `.env.example` if present | D10                                                                                              |
| Tests        | moved gateway tests into `packages/gateway/test/`; new role tests in `apps/server/test/`; degraded-mode tests in core | SC1–SC5                                                                                          |

Order: contracts first, then the package move with tests green at each step (move, re-export from
core temporarily if needed, then remove the re-export), then ports in core, then roles and the HTTP
adapter, then degraded mode, then the boundary rule and docs. Keep `pnpm boundaries` green at every
commit after T006.

Risks: the audit hash (SC5) — pin it with a test before moving. Dockerfile and turbo need the new
packages in the build graph; the Dockerfile copy steps may list packages explicitly.
