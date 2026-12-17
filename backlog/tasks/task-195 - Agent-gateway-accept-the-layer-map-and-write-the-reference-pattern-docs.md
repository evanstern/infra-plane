---
id: TASK-195
title: 'Agent gateway: accept the layer map and write the reference-pattern docs'
status: To Do
assignee: []
created_date: '2026-12-16T23:29:08Z'
labels:
  - agent-gateway
  - stage-1
  - adr
dependencies: []
priority: high
ordinal: 173000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Ratify ADR-0127 (agent gateway beside the core, eleven layers mapped, three stages). Add a docs page with the responsibility map, and a short reference-pattern section on each layer's doc page: what the hosted reference service does, what infra-plane does, where they differ.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 ADR-0127 is Accepted
- [ ] #2 docs/architecture/agent-platform-layers.md shows the eleven layers, their owner and their ports
- [ ] #3 Each layer's doc page has a reference-pattern section
- [ ] #4 No site-specific names (denylist check passes)
<!-- AC:END -->
