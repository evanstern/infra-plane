# Tasks: MCP 2026-07-28 support on the server and the gateway

## Phase 1: Shared

- [x] T001 Contracts: 2026 `_meta` keys, `resultType`, `server/discover` result, error codes (`gateway.header_mismatch`, `gateway.task_not_yours`, `-32020`, `-32022`); era detection helper with tests (D1)

## Phase 2: Infra-plane's own server

- [x] T002 SDK check/upgrade decision recorded; `/mcp` per-request handling for 2026 requests: `server/discover`, stateless tools/list with ttlMs/cacheScope private, tools/call with resultType, serverInfo; 2025 path and golden files unchanged (D2, SC1)

## Phase 3: Gateway

- [x] T003 Header check for 2026 POSTs (D3, SC2)
- [ ] T004 Method allow-list per era (D4)
- [ ] T005 MRTR relay with guard hook and audit (D5, SC3)
- [ ] T006 Task handles bound to the caller (D6, SC4)
- [ ] T007 Cache fields on relayed lists (D7)
- [ ] T008 Trace context in and out (D8)
- [ ] T009 Upstream era probe in mcp-upstream-http, stored on the record, shown in Settings (D9, SC5)

## Phase 4: Docs

- [ ] T010 Protocol versions section, tool-gateway layer page (D10)
