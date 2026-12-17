---
id: TASK-201
title: Gateway package, role setting and import rule
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:31Z'
updated_date: '2026-12-17T04:13:22Z'
labels:
  - agent-gateway
  - stage-2
  - gateway
dependencies:
  - TASK-195
priority: high
ordinal: 179000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Create packages/gateway and move today's MCP gateway (ADR-0070, ADR-0071) behind it, still in one process. Add IP_ROLE = all, app or gateway so the image can run as two containers. CI fails when packages/gateway imports anything but packages/contracts and its own ports. Chat degrades cleanly when the gateway is unreachable.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 packages/gateway holds caller auth, upstreams and gateway audit
- [x] #2 IP_ROLE all, app and gateway each start and serve their half
- [x] #3 CI checks the import rule
- [x] #4 With the gateway down, chat answers from knowledge and says tools are unavailable
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 171 (specs/171-gateway-package). Dispatch sonnet-implementer per phase or whole card. Then gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; subagent transcripts are not readable on this host.)
Deviations recorded in specs/171-gateway-package/deviations.md (9 items; none reopen ADR-0127). Local gate: 395/396 turbo tasks green; store-postgres needs docker (CI runs it). Not exercised: a real two-container compose.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Gateway moved into packages/gateway (relay, policy, upstreams, ext catalog, ports incl. audit/store, GatewayError). Core reaches it only via ToolGatewayPort and GatewayAdminPort. IP_ROLE all|app|gateway with internal ext routes behind a service token and a tool-gateway-http adapter. Degraded mode: chat runs without ext tools and says so; ext.call apply fails with gateway.unavailable, no retry. check-boundaries enforces the gateway import rule with a fixture self-test. docs/deploy.md#roles.
<!-- SECTION:FINAL_SUMMARY:END -->
