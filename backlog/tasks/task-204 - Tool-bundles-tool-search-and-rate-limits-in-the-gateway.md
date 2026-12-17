---
id: TASK-204
title: Tool bundles, tool search and rate limits in the gateway
status: In Progress
assignee: []
created_date: '2026-12-16T23:29:41Z'
updated_date: '2026-12-17T11:52:28Z'
labels:
  - agent-gateway
  - stage-2
  - gateway
dependencies:
  - TASK-201
priority: medium
ordinal: 182000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Named tool bundles as their own endpoints (virtual MCP servers), top-10 tool search on local embeddings, request and response hooks, and rate limits per caller and per upstream.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A bundle is reachable as its own endpoint with only its tools
- [ ] #2 Tool search returns the 10 best tools for a query
- [ ] #3 Hooks can change or refuse a request or response
- [ ] #4 Limits per caller and upstream are configurable and audited
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 178 (specs/178-gateway-bundles-search-limits). Dispatch sonnet-implementer per phase. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->
