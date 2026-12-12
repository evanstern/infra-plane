# Tasks: MCP auth gateway (spec 077, TASK-73)

**Input**: [spec.md](spec.md), [plan.md](plan.md), ADR-0070. Commit as `TASK-73 T0xx: <summary>`.
Tests first. No push. No real MCP server is contacted.

## Phase 1: Decision and plan

- [x] T001 spec.md, plan.md, tasks.md, deviations.md, ADR-0070 and its index row

## Phase 2: Contracts, ports and adapters

- [x] T002 Contracts: `mcp-gateway.ts`, agent-key `upstreams`, audit `gateway` surface and `surface` filter, eight `gateway.*` error codes plus `mcp_upstream.*`; tests
- [x] T003 Ports `GatewayCallerAuthPort`, `McpUpstreamPort` and their contract suites; `mcp-upstream` record type
- [x] T004 Agent keys carry `upstreams`; agent-key caller-auth adapter; tests
- [x] T005 `packages/mcp-upstream-fake` (demo server, control) and `packages/mcp-upstream-http` (fixture-server test); boundary rules, tsconfig references, workspace links

## Phase 3: Core and server

- [x] T006 Upstream service: layering, per-field source, disable, reset, check, header status; tests
- [x] T007 Tool policy and 60 s cache; relay (method allow-list, errors, audit per D7); tests
- [x] T008 Operations (`gateway_upstreams_list` and the operator-only edits), tool-set, port features; goldens
- [ ] T009 Config (`IP_MCP_UPSTREAMS_FILE`, `IP_MCP_UPSTREAMS=fake`, control port), wiring, the route, `/api/mcp-upstreams`, agent-key API; demo compose (9507)

## Phase 4: Web, e2e, docs

- [ ] T010 Settings → MCP servers; key form upstreams field; Audit "Gateway" filter; web tests
- [ ] T011 `e2e/mcp-gateway.spec.ts` (user stories 1 to 3)
- [ ] T012 `docs/mcp-gateway.md`, `docs/deploy.md` rows, README env line
- [ ] T013 Hard-coded counts, `pnpm check --continue`, full e2e on the native demo stack, screenshots, denylist
- [ ] T014 Board: criteria, plan, notes, final summary
