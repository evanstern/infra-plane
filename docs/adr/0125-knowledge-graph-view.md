---

number: 0125
title: The knowledge graph view is the dependency map with documents added, behind its own source port
date: 2026-12-13
status: Accepted
tags: [architecture, knowledge, ui]
---

# ADR-0125: The knowledge graph view is the dependency map with documents added, behind its own source port

## Context

TASK-80 asks for entities, their dependencies and the documents about them to be browsable as a
graph (design research feature A12). Three questions were open on the card: where the graph comes
from (the card asked whether a context engine's own graph is reused rather than rebuilt), how a
document is tied to an entity, and what the view shows at a time.

Operator decision card W5-OC-1 holds the three choices. It was still open when this was built; the
choices below are the orchestrator's recommendations, built as written. The orchestrator updates
this note when the card is answered.

## Decision

1. **Graph source.** infra-plane's own dependency map (spec 055) is the spine, with documents
   added. A context engine that has its own graph may add edges through a new optional port, the
   **knowledge-graph source port** (`KnowledgeGraphSourcePort`: a name and `edges(deadline)`).
   It is separate from the context-source port, so ADR-0015 is untouched: no capability, no
   method and no meaning of that port changes. An engine edge carries `origin: "engine"` and the
   engine's name, is drawn dashed, and is dropped when it names an entity the dependency graph
   does not hold. The first adapter is `fake` (demo and tests), switched by
   `IP_KNOWLEDGE_GRAPH=fake` and refused when `NODE_ENV=production`. Unset: no engine edges. An
   Akashic adapter is a follow-up card.
2. **Which entity a document is about.**
   - A link is **declared** when the catalog entry of a service lists the document in `docs`
     (basis `catalog`) or the document's YAML front matter lists the entity under `entities`
     (basis `declared`; keys as the dependency map spells them).
   - A link is a **guess** (basis `search`) when the document is a top hit of a search of a
     document source for the focused entity's key or name and its front matter does not list that
     entity.
   - Searching is for the focused entity only, with the top five hits per source, fetched within
     a five-second budget. The whole-estate read shows catalog links only and never searches.
     Personal sources are never searched: they are read only on an operator's opt-in (spec 071),
     and a map has no one to ask.
3. **Focus.** The view opens on one entity with its neighbours up to two steps (depth 1 or 2,
   default 2) and the documents linked to them. Clicking a node refocuses. The whole-estate
   dependency map stays on `/estate/map`; the knowledge view is `/estate/map?focus=<key>`, the
   "Documents" mode of the same page. Each entity page gets an "Open in map" link.

The read is `GET /api/knowledge-graph` and the operation `get_knowledge_graph`. It is cut to the
caller's authorization scope like other list reads (ADR-0100): a document linked only to entities
the caller may not read is dropped.

## Consequences

- Nothing is stored. The view is read on demand from the dependency map, the catalog and the
  document sources, so it is as fresh as they are and costs a search per focused read.
- A guess is only a guess. It is drawn dashed, labelled, and can be hidden ("Show guesses"); a
  document becomes a declared link when its author adds one line of front matter.
- A source that fails or runs out of time is named in `skipped`; the rest of the view still shows.
- A real engine's graph needs its own adapter and its own mapping from the engine's resources to
  entity keys, with a live check. That is a follow-up card, not part of this decision.
- If the card answers differently (for example, the engine's graph as the spine), the decision is
  superseded by a new ADR; this one is not rewritten.

## References

- Spec 132 (`specs/132-knowledge-graph-view/`), spec 055 (dependency map), ADR-0015, ADR-0100.
- `docs/knowledge-graph.md`; operator decision card W5-OC-1 (open).
