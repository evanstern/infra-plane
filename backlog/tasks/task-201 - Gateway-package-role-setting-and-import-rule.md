---
id: TASK-201
title: Gateway package, role setting and import rule
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:31Z'
updated_date: '2026-12-17T03:35:44Z'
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
- [ ] #1 packages/gateway holds caller auth, upstreams and gateway audit
- [ ] #2 IP_ROLE all, app and gateway each start and serve their half
- [ ] #3 CI checks the import rule
- [ ] #4 With the gateway down, chat answers from knowledge and says tools are unavailable
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 171 (specs/171-gateway-package). Dispatch sonnet-implementer per phase or whole card. Then gate, PR, merge on green.
<!-- SECTION:PLAN:END -->
