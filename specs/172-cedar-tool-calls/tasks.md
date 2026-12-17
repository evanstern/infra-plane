# Tasks: Cedar over tool calls

Plan: `packages/authz-cedar` (schema generation, log-only split, `==` lint), `packages/core/src/app/authz/*`
and `ports/authorization.ts` (tool action, input projection, taint, policy ids), `operations/invoke.ts`
and the MCP/chat tool-set builders (list filter), `packages/gateway` (`GatewayPolicyPort`, decide on
`tools/call`, filter `tools/list`), `apps/server` (adapter wiring), audit/span attributes, docs.

## Phase 1: Schema

- [x] T001 zod → Cedar type mapper with omitted-path report, unit tests (D3)
- [x] T002 Generated schema: one `tool:<id>` action per operation in its coarse group, `ext.read`/`ext.change`, context type; generator script and committed `generated.cedarschema` with a freshness test (D1, D6)
- [x] T003 `base.cedar` to `in`; start-up refusal of `==` on a coarse action naming the policy id and doc page; existing authz tests green (D2, SC5)

## Phase 2: Decisions

- [x] T004 `authorizeOperation` decides with `tool:<id>`, projected `context.input`, `context.taint = "clean"` (D4, D5, SC1)
- [x] T005 Log-only split and `authz.would_deny` audit row and span attributes (D8, SC3)
- [ ] T006 Policy ids on every decision in audit and spans (D9, SC4)

## Phase 3: Lists and the gateway

- [ ] T007 Filter `/mcp` tools/list and the chat tool set by policy (D7, SC2)
- [ ] T008 `GatewayPolicyPort` in the gateway package; decide `tools/call`, filter relayed `tools/list`; server adapter; legacy allows (D6, D7, SC2)

## Phase 4: Docs

- [ ] T009 Policy help page with examples, policy layer page, ADR index rows (D10)
