# Implementation Plan: Pass-through MCP tools behind the gateway

**Spec**: [spec.md](spec.md). Task TASK-102, spec 078. Decision record: ADR-0071.

## Summary

Operators can offer a gateway upstream's tools to infra-plane's own agents. Each offered tool is an
operation `ext.<server>.<tool>` built per request from the gateway's upstream catalog. Calls go
through the in-process gateway relay (policy, method check, audit); a `change` tool only proposes
an `ext.call` plan and runs after approval. Results are untrusted and render only as a table or
text. No new external dependencies.

## Technical context

- **Language/stack**: TypeScript, Hono, zod 4, the MCP SDK already used by `apps/mcp`.
- **Storage**: `offered` on the existing `mcp-upstream` records (file and app layering as in TASK-73).
- **Testing**: vitest (contracts, core, server, web), regenerated MCP goldens, Playwright
  (`e2e/pass-through-tools.spec.ts`).

## Patterns to follow (grounded in the code)

| Need | Pattern |
| --- | --- |
| Layered config with per-field source | `packages/core/src/app/gateway/upstreams.ts` (`offered` follows `allowTools`) |
| In-process relay and audit | `packages/core/src/app/gateway/relay.ts` (`dispatch`, new `extCatalog`, `callExt`) |
| Per-request operations | `packages/core/src/app/operations/ext.ts` (`buildExtOperations`), used by `qa.ts`, `apps/mcp/src/server.ts`, `apps/api/src/api/assist.ts` |
| Tool-set entries, key scope | `packages/core/src/app/operations/tool-sets.ts` (`ext:*`, `ext:<server>` in the key's tool-set string) |
| Plan family | `packages/core/src/app/gate-ext.ts` (family `ext`, action `ext.call`), `gate.ts` registration |
| Result rendering | `OperationDisplay.kindFor` and the existing `table` and `log` display kinds |
| Untrusted envelope | `untrusted()` in the operation layer |
| Settings | `apps/web/app/components/settings/mcp-servers-section.tsx` |

## Design

- **Naming.** Operation id `ext.<server>.<tool>`; MCP and model wire name `ext_<server>_<tool>`.
- **Catalog.** `GatewayService.extCatalog()` lists enabled upstreams' policy-allowed, offered tools
  with state (`offered`, `schema_invalid`, ...). `usableInputSchema` (D7) requires an object schema
  of bounded size; otherwise the tool is not offered and Settings shows the reason.
- **Calls.** `callExt` builds a `tools/call` message and runs it through `dispatch` with the
  assistant or key as actor. The audit entry stays on surface `gateway`; its target adds `surface`
  (`assistant`/`mcp`), `operation` and, for plan-applied calls, `planId`.
- **Change tools.** The operation's effect is `change`, its `run` calls `gate.planChange` with
  `ext.call` and returns the plan. Fingerprint: server, tool, sha256 of arguments, offered state,
  target counter. Risk: unguarded. No inverse. `plan_change` refuses `ext.call` so plans come only
  from the ext tool, which checks the key's reach.
- **Results.** A flat JSON array up to 200 rows is a `table`; anything else is text up to 32 KB
  with a notice, shown with the `log` kind. Both are wrapped untrusted. The tool set is fixed at
  turn start.
- **Key reach.** A key sees an ext tool only when its tool-set string has `ext:*` or `ext:<server>`
  and its `upstreams` list names the server.
- **Late binding.** The gate is built before the gateway; a `gatewayHolder` is read lazily so the
  `ext` family needs no construction cycle. With no gateway the family reports unsupported.

## Risks

- A permissive hand-rolled schema validator covers a JSON Schema subset; unsupported keywords are
  not enforced (the upstream remains the authority).
- In-process calls open no upstream session.
