---
id: TASK-214
title: 'Akashic: document parsing and a vector index inside the engine'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:30:17Z'
updated_date: '2026-12-17T09:33:35Z'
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
- [x] #1 Akashic returns page-numbered citations for parsed documents
- [x] #2 Akashic serves semantic search from its own index
- [x] #3 Infra-plane needs no change beyond its existing context-source adapter
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Akashic side: design docs/superpowers/specs/2026-12-17-document-parsing-design.md in evanstern/akashic, PR 4 (squash-merged). Infra-plane side (this branch): source-akashic passes Akashic's hit locator (#page=N) through to citations and strips the fragment in currentVersion; tests; board.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(1: akashic build; 2: akashic lint fix; 3: source-akashic locator. served= from reports.)
Akashic PR evanstern/akashic#4 squash-merged 2026-12-17 (CI green incl. Postgres tests). AC3 note: infra-plane change stayed in the existing adapter plus three optional fields on core's SourceHit (locator, page, heading), additive.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Akashic parses stored documents into page-numbered passages (docling-serve, pdftotext or fake adapters; AKASHIC_DOCPARSE, off by default), indexes them in its own BM25 and pgvector lanes, and returns page-numbered hits (akashic:<entry>#page=N) from search_knowledge and build_context, plus get_document_passage. Infra-plane's source-akashic carries the page locator into citations; nothing is copied into the core.
<!-- SECTION:FINAL_SUMMARY:END -->
