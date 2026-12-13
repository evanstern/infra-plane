---
id: TASK-153
title: 'Knowledge graph: Akashic adapter for the knowledge-graph source port'
status: To Do
assignee: []
created_date: '2026-12-13T06:23:42Z'
labels:
  - roadmap
dependencies: []
ordinal: 142000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up of TASK-80 (spec 132, ADR-0125). Write the Akashic adapter of KnowledgeGraphSourcePort: read Akashic's get_topology over MCP, map its resources to infra-plane entity keys by declared names, and add its edges to the knowledge graph view as engine edges. Needs a live check with the operator before it is switched on. Config would extend IP_KNOWLEDGE_GRAPH (a new value beside fake).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An adapter reads get_topology over MCP and returns EngineEdge entries keyed by entity keys; resources with no matching entity are dropped
- [ ] #2 IP_KNOWLEDGE_GRAPH accepts the new value, documented in docs/deploy.md and docs/knowledge-graph.md
- [ ] #3 A live check with the operator shows the engine's edges on the map
<!-- AC:END -->
