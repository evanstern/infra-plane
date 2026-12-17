---
id: TASK-200
title: MCP 2026-07-28 support on the server and the gateway
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:27Z'
updated_date: '2026-12-17T07:10:58Z'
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
- [ ] #1 2025 clients and 2026-07-28 clients both work against /mcp and the gateway
- [ ] #2 Header and body mismatch is refused with the protocol's error
- [ ] #3 input_required requests are relayed and audited
- [ ] #4 Task handles can't be used by another caller
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 175 (specs/175-mcp-2026-07-28). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->
