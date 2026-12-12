---
id: TASK-73
title: MCP auth gateway for internal MCP servers that have no auth
status: Done
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T08:18:53Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 72000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Outcome. Internal MCP servers without auth are reachable only through infra-plane, which authenticates (agent keys, first adapter) and audits every call. Proxy only: pass-through tools are TASK-102. Spec: specs/077-mcp-auth-gateway (ADR-0070).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An agent key reaches a fake upstream end to end in e2e, and the calls appear on the Audit page
- [x] #2 A non-read-only tool is refused by default and allowed once named in allowTools
- [x] #3 No upstream is reachable without a key that lists it
- [x] #4 FR-1/FR-3: only the D6 methods are relayed to enabled upstreams; tool calls obey the policy and tools/list is filtered to match
- [x] #5 FR-2: every relayed or refused message is audited per D7, without arguments or results
- [x] #6 FR-4/FR-5: upstreams layer config file and app records per ADR-0043; header secrets are env-var names only
- [x] #7 FR-6: both ports have fakes and contract suites; CI needs no real upstream
- [x] #8 FR-7: docs/mcp-gateway.md documents config, file format, policies, key scoping and an AI-guided setup checklist
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
specs/077-mcp-auth-gateway/plan.md and tasks.md (T001-T014): ports and contracts, agent-key caller auth, http and fake upstream adapters, gateway relay and policy, route and Settings API, web Settings and Audit filter, e2e, docs.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: add pass-through tools (MCP consumption level 3) as a registry namespace behind the gateway. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives in Settings as the list of MCP servers behind the gateway, with their calls on the Audit page (docs/design/product/SPEC.md sections 12, 14.5). Pass-through tools (level 3) are carded as TASK-102, which depends on this card; the operator asked that they not be forgotten.

Spec 077 (specs/077-mcp-auth-gateway). Evan 2026-12-12 05:56Z: caller auth = agent keys first, OIDC later. Proxy only; re-export is TASK-102. ADR-0070.

Spec 077 (specs/077-mcp-auth-gateway) built on this branch; deviations in specs/077-mcp-auth-gateway/deviations.md.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
MCP auth gateway built: ALL /mcp/gateway/:upstream, agent-key caller auth, GatewayCallerAuthPort and McpUpstreamPort with contract suites, http and fake adapters, readOnly/allowList/all tool policy with filtered cached tools/list, hash-only audit with a Gateway filter, Settings MCP servers, key upstreams field, gateway_upstreams_list op, docs and e2e. pnpm check green (236/236); full e2e 172 passed on the native demo stack.
<!-- SECTION:FINAL_SUMMARY:END -->
