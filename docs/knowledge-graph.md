# The knowledge graph view

The estate map can show the documents about an entity next to what it runs on and what leans on
it. Open `/estate/map`, choose **Documents**, and pick an entity (or use **Open in map** on any VM,
node, stack, service or share page). The design is `specs/132-knowledge-graph-view/` and
ADR-0125.

Everything below uses placeholders; replace them in your own documents and configuration, never
in this repository.

## What it shows

- The **focus**: one entity, in bold.
- Its **neighbours** up to 1 or 2 steps away (default 2), from the dependency map
  ([`dependencies.md`](dependencies.md)), plus edges a context engine reports (dashed).
- The **documents** linked to any of them, in a column on the right. A document opens at its own
  address; one without an address opens its entity's Docs tab.
- Click an entity to refocus on it.

A **solid** line from an entity to a document means the link is known: the document says it is
about that entity, or the service's catalog entry lists it. A **dashed** line is a guess: the
document turned up in a search for the entity but does not say it is about it. Turn **Show
guesses** off to hide them.

Nothing is stored. The view is read when you open it, so it is as fresh as the dependency map, the
catalog and the document sources. A source that fails or is late is named on the page ("Not read
in time or unavailable") and the rest still shows. At most 200 entities and 100 documents are
shown, and the page says how many were left out.

## How to say what a document is about

Pick either, or both.

**Front matter.** Start the Markdown document with a YAML block that lists the entities it is
about:

```yaml
---
entities: [vm:101, service:emby]
---
```

Keys are the ones the dependency map uses: `vm:<vmid>`, `node:<name>`, `host:<name>`,
`stack:<host>/<stack>`, `workload:<host>/<id>`, `service:<name>`, `share:<instance>/<share>`. A
list or a single key both work. A key that does not parse, or YAML that does not parse, declares
nothing; the document is never refused.

**Catalog docs.** On a service's catalog entry (`docs`, see
[`service-catalog.md`](service-catalog.md)), add the document by URL or as `akashic:<id>`. It then
shows linked to that service.

## What is searched, and when

Only the focused entity is searched, never the whole estate. The app searches each configured
document source (the ones Q&A uses) for the entity key and its name, takes the top 5 hits per
source and reads them (the whole step is limited to 5 seconds). A hit whose front matter lists the
entity is a declared link; any other is a guess. Personal sources (spec 071) and live-state
sources are never searched. The whole-estate read (no focus) shows catalog links only.

## A context engine's own graph

A context engine that keeps a graph of its own can add edges through the **knowledge-graph source
port** (`packages/core/src/ports/knowledge-graph-source.ts`). It is separate from the
context-source port (ADR-0015 is unchanged). The port has a `name` and `edges(deadline)`, which
returns `{ from, to, relation, via }` between entity keys. An edge that names an entity the
dependency map does not hold, or repeats a dependency edge, is dropped. Engine edges show dashed
and carry the engine's name.

| Adapter | Use                                                                |
| ------- | ------------------------------------------------------------------ |
| `fake`  | The demo and tests: a VM-to-VM edge and a service-to-service edge. |

An Akashic adapter (its `get_topology` over MCP) is a follow-up card.

## Configuration

| Variable             | Meaning                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_KNOWLEDGE_GRAPH` | `fake` (demo only, refused when `NODE_ENV=production`) or unset: no engine edges. The view itself, its documents and its guesses need no configuration. |

## Where else it appears

- `GET /api/knowledge-graph?focus=<key>&depth=1|2&hints=true|false`, operator session. Cut to what
  the signed-in person may read: a document linked only to entities outside their scope is dropped.
- The read tool `get_knowledge_graph` (same inputs), offered to agents with the dependency map.
