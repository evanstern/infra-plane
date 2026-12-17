---
id: TASK-214
title: 'Akashic: document parsing and a vector index inside the engine'
status: To Do
assignee: []
created_date: '2026-12-16T23:30:17Z'
labels:
  - agent-gateway
  - stage-2
  - knowledge
  - repo-akashic
dependencies:
  - TASK-195
priority: medium
ordinal: 192000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Work in the akashic repository: document parsing with page numbers (Docling) and a pgvector index inside Akashic, so infra-plane keeps copying nothing (ADR-0015).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Akashic returns page-numbered citations for parsed documents
- [ ] #2 Akashic serves semantic search from its own index
- [ ] #3 Infra-plane needs no change beyond its existing context-source adapter
<!-- AC:END -->
