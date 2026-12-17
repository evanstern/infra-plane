---
id: TASK-200
title: MCP 2026-07-28 support on the server and the gateway
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:27Z'
updated_date: '2026-12-17T11:02:42Z'
labels:
  - agent-gateway
  - stage-2
  - mcp
dependencies:
  - TASK-195
priority: high
ordinal: 178000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Serve both MCP protocol eras: move our server to per-request handling with server/discover; the gateway allows server/discover, checks Mcp-Method and Mcp-Name headers against the body, relays input_required, binds task handles to the caller, honours ttlMs and cacheScope, passes traceparent; the upstream client probes with server/discover.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 2025 clients and 2026-07-28 clients both work against /mcp and the gateway
- [x] #2 Header and body mismatch is refused with the protocol's error
- [x] #3 input_required requests are relayed and audited
- [x] #4 Task handles can't be used by another caller
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 175 (specs/175-mcp-2026-07-28). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Second dispatch merged main after TASK-202: one GatewayGuardPort (spec 173's), guard.blocked kept at 422, whole-result screening skips input_required replies (screened under D5).

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
MCP 2026-07-28 support (spec 175): /mcp and the gateway serve both protocol eras per request (2025 sessions and 2026 stateless). Mcp-Method/Mcp-Name headers checked against the body with the revision's refusals; input_required results relayed, audited and their input requests screened by the guard (block = guard.blocked); task handles bound to the caller that got them; tool lists carry ttlMs and private cacheScope; traceparent passed through. Docs and deviations in specs/175-mcp-2026-07-28.
<!-- SECTION:FINAL_SUMMARY:END -->
