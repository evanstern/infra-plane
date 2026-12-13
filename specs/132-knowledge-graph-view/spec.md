# Feature Specification: Knowledge graph view

**Feature branch:** `task-80-local` · **Card:** TASK-80 · **Spec:** 132 · **ADR:** 0125
**Status:** Draft. Builds on spec 055 (dependency map) and the context sources (ADR-0015).

## Context

The dependency map (spec 055) shows what runs on what. The documents about those entities live in
the context sources and the service catalog. TASK-80 puts them in one browsable view: an entity,
what is around it, and the documents about all of it. The three open choices (graph source, how a
document names its entity, focus) were put to the operator by decision cards (W5-OC-1). He picked
the recommendations on 2026-12-13; the decisions below are those picks (ADR-0125).

## Design decisions

- **D1. The spine is the dependency map.** The view is the dependency service's graph with
  documents added. Nothing is stored; each read builds the view from the dependency map, the
  catalog and the document sources.
- **D2. A new optional port, not a change to the context-source port.** `KnowledgeGraphSourcePort`
  (`packages/core/src/ports/knowledge-graph-source.ts`): a `name` and `edges(deadline)` returning
  `{ from, to, relation, via }` between entity keys. ADR-0015 is untouched. An engine edge is
  shown with `origin: "engine"` and the engine's name, and is dropped when it names an entity the
  dependency graph does not hold. Adapter in this spec: `fake`. An Akashic adapter is a follow-up
  card (`get_topology` over MCP, mapping resources to entity keys by declared names, with a live
  check with the operator).
- **D3. Switch.** `IP_KNOWLEDGE_GRAPH` = `fake` | unset. `fake` is demo only and refused when
  `NODE_ENV=production`. Unset: no engine edges; the dependency map and documents still show.
- **D4. Declared links.** (a) A service's catalog `docs` entries link a document to that service
  (basis `catalog`; a `ref` of `akashic:<id>` has no URL). (b) A document whose YAML front matter
  has `entities: [vm:101, service:emby]` links to each listed entity (basis `declared`). Keys must
  match `DEPENDENCY_ENTITY_KEY_RE`; an invalid key, broken YAML or an unclosed block declares
  nothing and is never an error.
- **D5. Search hints, for the focused entity only.** The service searches each configured
  non-personal document source for the entity key and for its name, takes the top 5 hits per
  source, fetches them, and parses their front matter. A document that lists the focused entity
  is `declared`; any other hit is a guess (`basis: "search"`). All of it runs within one 5-second
  budget; a source that fails or is late is named in `skipped` and the rest still shows. A
  whole-estate read (no focus) never searches. Personal sources are never searched (spec 071).
- **D6. Focus and depth.** `focus` is an entity key; `depth` is 1 or 2 (default 2); the view holds
  the focus, its neighbours up to `depth` steps (edge direction ignored) and the documents linked
  to any of them. Without `focus` the whole estate is returned with catalog links only.
- **D7. Caps.** At most 200 entities and 100 documents; the rest are counted in
  `truncated.{entities,documents}`. The focus is always kept; nearer entities are kept first; a
  document with a declared or catalog link sorts before a guess.
- **D8. `hints`.** `hints=false` drops guesses on the server. The page always reads guesses and
  hides them locally ("Show guesses", default on) so the toggle costs no read.
- **D9. Wire.** `GET /api/knowledge-graph?focus=&depth=&hints=` and the read operation
  `get_knowledge_graph` (effect read, in the default agent set), both returning the contract view
  `{ focus, depth, entities, edges, documents, missing, skipped, truncated, readAt }`. Each call
  is audited once as a read. An unparseable focus is `bad-input` (400), an unknown one
  `dependencies.not_found` (404).
- **D10. Authorization (ADR-0100).** The path's `focus` query names the resource the request is
  checked against, as `entity` does for `/dependencies`; no focus is an estate-wide read. The
  result is then cut to what the caller may read: entities they may not read go with their edges,
  a document keeps its links to readable entities and is dropped when none is left.
- **D11. Web.** `/estate/map` gains a "Documents" mode (`?focus=<key>`, `?depth=1`,
  `?guesses=off`) beside "Dependencies". It draws the dependency map's columns plus a Documents
  column. A document is a distinct node (document icon): it opens the document's address, or its
  first linked entity's Docs tab when it has none. Declared and catalog links are solid, guesses
  are dashed and can be hidden. Clicking an entity refocuses. Below 700 px the drawing gives way
  to lists. Each entity page (VM, node, stack, service, share) has an "Open in map" link.
- **D12. Demo.** `IP_KNOWLEDGE_GRAPH: fake` in the demo compose. The demo document source holds
  one document with `entities: [vm:9001, service:shop]` front matter and one that only mentions
  VM 9001; the fake engine adds an edge from VM 9001 to VM 9002.

## Success criteria

- **SC1** The front matter parser reads flow and block lists and a single string, drops invalid
  and repeated keys, and declares nothing for missing, broken or oversized front matter.
- **SC2** For a focus, a document whose front matter lists it is `declared`, one that only
  matched the search is `search`, a catalog doc is `catalog`; one document found several ways has
  one entry with its strongest basis per entity.
- **SC3** A whole-estate read runs no search. A personal or live source is never searched.
- **SC4** A source that fails or is late is named in `skipped`; the rest of the view is intact;
  the read ends within the deadline.
- **SC5** Depth 1 and 2 return the matching neighbourhood; entities and documents are capped and
  the rest counted.
- **SC6** Engine edges join the graph with `origin: "engine"` and the engine's name; duplicates of
  a dependency edge and edges to unknown entities are not added; a failing engine is `skipped`.
- **SC7** `focus` is the authorization resource of the route; a scoped caller never sees an
  out-of-scope entity, or a document linked only to one.
- **SC8** The page shows declared and catalog links solid and guesses dashed; "Show guesses" hides
  them without another read; clicking an entity refocuses; entity pages link to the map.
- **SC9** e2e: on the demo, focusing VM 9001 shows a declared document and a dashed guess, and
  turning guesses off removes the guess. Existing tests, goldens and contract suites pass.
- **SC10** `docs/knowledge-graph.md` documents what the view shows, how to declare links (front
  matter and catalog docs), the port and its adapters, and the switch; `docs/deploy.md` documents
  `IP_KNOWLEDGE_GRAPH`.
