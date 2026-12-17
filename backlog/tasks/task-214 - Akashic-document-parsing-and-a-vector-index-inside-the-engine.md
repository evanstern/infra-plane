---
id: TASK-214
title: 'Akashic: document parsing and a vector index inside the engine'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T23:30:17Z'
updated_date: '2026-12-17T06:57:16Z'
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Akashic side: design docs/superpowers/specs/2026-12-17-document-parsing-design.md in evanstern/akashic, PR 4 (squash-merged). Infra-plane side (this branch): source-akashic passes Akashic's hit locator (#page=N) through to citations and strips the fragment in currentVersion; tests; board.
<!-- SECTION:PLAN:END -->
