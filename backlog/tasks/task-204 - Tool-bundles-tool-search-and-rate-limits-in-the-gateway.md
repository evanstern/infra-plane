---
id: TASK-204
title: Tool bundles, tool search and rate limits in the gateway
status: Done
assignee: []
created_date: '2026-12-16T23:29:41Z'
updated_date: '2026-12-17T13:33:48Z'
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
- [x] #1 A bundle is reachable as its own endpoint with only its tools
- [x] #2 Tool search returns the 10 best tools for a query
- [x] #3 Hooks can change or refuse a request or response
- [x] #4 Limits per caller and upstream are configurable and audited
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 178 (specs/178-gateway-bundles-search-limits). Dispatch sonnet-implementer per phase. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= from the implementer's report (transcript not readable here). Deviations: specs/178-gateway-bundles-search-limits/deviations.md (hooks on tools/call only; bundle calls open their own upstream session; per-process limits).

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Gateway bundles, tool search, hooks and rate limits (spec 178): named bundles served at /mcp/gateway/bundle/<name> (file + mcp-bundle records, Settings editing), only their tools, Cedar-filtered, both MCP eras; gateway__search_tools with lexical (BM25), embeddings (OpenAI-compatible, packages/embed-openai, lexical fallback) and fake adapters; request/response hooks (fake, header-inject, deny-args, http in packages/hook-http) that can only narrow (Cedar re-checks replaced requests, the guard screens replaced responses); per-caller and per-upstream/bundle token buckets with 429 + Retry-After, audited. Docs: mcp-gateway sections, docs/gateway adapter pages, help note tool-bundles.
<!-- SECTION:FINAL_SUMMARY:END -->
