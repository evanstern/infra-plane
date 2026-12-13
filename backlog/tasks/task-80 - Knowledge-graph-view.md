---
id: TASK-80
title: Knowledge graph view
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T06:59:35Z'
labels:
  - roadmap
  - slice
milestone: m-2
dependencies:
  - TASK-47
ordinal: 79000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Entities, their dependencies and the documents about them are browsable as a graph: the estate map's Documents mode puts one entity in focus with its neighbours and the documents about them. Spec 132, ADR-0125.

**Scope.** The dependency map (spec 055) is the spine; documents are added from the service catalog's docs, from documents whose front matter lists their entities, and (for the focused entity only) from a search of the document sources, drawn as dashed guesses that can be hidden. A context engine's own graph can add edges through a new optional knowledge-graph source port (separate from the context-source port; ADR-0015 untouched); the first adapter is fake, an Akashic adapter is a follow-up card. Read through GET /api/knowledge-graph and the get_knowledge_graph tool, cut to the caller's authorization scope. Entity pages get an Open in map link.

**Decisions.** The three choices (graph source, how a document names its entity, focus) are on operator decision card W5-OC-1, open: built on the recommendation, to be updated when answered.

**Builds on:** the dependency map (TASK-47) and the context sources.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Contracts, a knowledge-graph source port and a pure front matter parser exist; a document's front matter entities list is read, and broken or oversized front matter declares nothing
- [x] #2 The knowledge-graph service returns the focus, its neighbours to depth 1 or 2, engine edges and documents linked as declared, catalog or search; only the focused entity is searched, personal and live sources never are, a late or failing source is named in skipped, and entities and documents are capped with the rest counted
- [x] #3 get_knowledge_graph (read, default agent set, audited) and GET /api/knowledge-graph exist; focus is the authorization resource and the result is cut to the caller's scope
- [x] #4 IP_KNOWLEDGE_GRAPH (fake or unset, fake refused in production) is wired in the server, the fake adapter and demo documents exist, and the demo compose sets it
- [x] #5 /estate/map has a Documents mode with a focus picker, depth 1 or 2 and a Show guesses toggle; documents are a distinct node kind, declared and catalog links are solid, guesses dashed; clicking an entity refocuses; narrow screens keep a list form; entity pages link Open in map
- [x] #6 ADR-0125, spec 132 (spec, plan, tasks), docs/knowledge-graph.md and the docs/deploy.md row are written
- [ ] #7 Unit, server, API and web tests and an e2e spec against the demo pass; pnpm check is green
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the Estate map view: the dependency map of TASK-47 with documents added (docs/design/product/SPEC.md section 14.3). Uses the structured-graph rendering of the diagram block (TASK-95); no model-written diagrams.

Built on spec 132 / ADR-0125. Open: operator card W5-OC-1 (recommendation built). AC 7 open: store-postgres tests need Docker (not available here) and the e2e spec was not run locally. Follow-up card TASK-152 (Akashic adapter).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

2026-12-13: Evan picked all three W5-OC-1 recommendations (our map + optional engine graphs; declared links + search hints; one entity, expand by click). The follow-up card is TASK-153, not TASK-152 (152 belongs to lane A).

2026-12-13 07:05Z: follow-up card renumbered to TASK-154 (153 is lane B's). Local e2e: knowledge-graph spec passes; full suite reached 158 of about 245 with no failure before the container recycled.
<!-- SECTION:NOTES:END -->
