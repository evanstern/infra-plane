# Tasks: Pass-through MCP tools (spec 078, TASK-102)

**Input**: [spec.md](spec.md), [plan.md](plan.md), ADR-0071. Commit as `TASK-102 T0xx: <summary>`.
Tests first. No push. No real MCP server is contacted.

## Phase 1: Decision and plan

- [x] T001 spec.md, plan.md, tasks.md, deviations.md, ADR-0071 and its index row

## Phase 2: Contracts and core

- [x] T002 Contracts: `offered`, ext naming and limits, `ext.call` plan action, three `ext.*` error codes, key `extTools`, preview kind; tests
- [x] T003 Gateway: `offered` layering, `extCatalog`, `callExt`, relay `dispatch` refactor; tests
- [x] T004 `ext` gate family (`ext.call`), fingerprint and drift; tests
- [x] T005 Ext operations, tool-set entries, chat tool loop, result rendering, injection test

## Phase 3: Surfaces

- [x] T006 Server wiring (gateway holder), `/mcp` per key, assistant profile, key API; goldens
- [x] T007 Settings toggles, "Tools here" grouping, key form field, plan card; web and ui tests

## Phase 4: e2e, docs, close

- [x] T008 Demo config (echo/stats read, restart_thing change), fake `stats` rows, gateway e2e adjusted
- [x] T009 `e2e/pass-through-tools.spec.ts` (user stories 1 to 3, injection)
- [x] T010 `docs/mcp-gateway.md` "Pass-through tools"
- [x] T011 Hard-coded counts, `pnpm check --continue`, full e2e on the native demo stack, screenshots, denylist
- [x] T012 Board: criteria, plan, notes, final summary
