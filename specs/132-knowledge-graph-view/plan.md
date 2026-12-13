# Implementation Plan: Knowledge graph view

**Spec:** 132 · **Card:** TASK-80 · **ADR:** 0125

| Layer | Where | Change |
| ----- | ----- | ------ |
| Contracts | `packages/contracts/src/knowledge-graph.ts` | request (`focus`, `depth`, `hints`), edge, document, link and view schemas; caps |
| Port | `packages/core/src/ports/knowledge-graph-source.ts` | `KnowledgeGraphSourcePort`, `EngineEdge` |
| Parser | `packages/core/src/app/knowledge-graph/front-matter.ts` | `declaredEntities`, pure |
| Service | `packages/core/src/app/knowledge-graph/service.ts` | `createKnowledgeGraphService`: neighbourhood, catalog and declared links, bounded search, engine edges, caps |
| Scope | `packages/core/src/app/authz/filters.ts` | `filterKnowledgeGraph` |
| Operation | `packages/core/src/app/operations/knowledge-graph.ts`, `index.ts`, `tool-sets.ts` | `get_knowledge_graph`, read, in the default agent set |
| Fake source | `packages/source-fake/src/knowledge-graph.ts`, `demo.ts` | fake engine edges; two demo documents |
| API | `apps/api/src/api/knowledge-graph.ts`, `app.ts`, `auth/authorize.ts` | `GET /api/knowledge-graph`; `focus` as the resource |
| Wiring | `apps/server/src/knowledge-graph-wiring.ts`, `app.ts`, `env.ts`, `config.ts` | the service over `qaPorts.sources`, the catalog and the dependency service; `IP_KNOWLEDGE_GRAPH` |
| Web | `apps/web/app/components/knowledge-map.tsx`, `lib/knowledge-map.ts`, `routes/estate.map.tsx`, `components/shell/entity-frame.tsx` | Documents mode, layout, "Open in map" |
| Demo | `deploy/compose.demo.yaml` | `IP_KNOWLEDGE_GRAPH: fake` |
| Docs | `docs/knowledge-graph.md`, `docs/deploy.md`, ADR-0125 | switch, front matter, port |
| Tests | contracts-free; core, source-fake, server, api, web, `e2e/knowledge-graph.spec.ts` | SC1 to SC9 |

Interpretations: the view needs no separate service wiring in `apps/server/src/index.ts` because
`createApp` builds it from the config and the services it already holds (the dependency service,
the catalog, the Q&A sources); the page keeps the whole-estate dependency map as its default and
loads the knowledge view client side, so the route's loader and its test are unchanged; entity
pages for a share link to `share:<instance>/<name>`, which the graph may not hold (the page then
shows the not-found message); personal sources are skipped because a map has no one to opt in;
the whole-estate read in the API carries no scope cut beyond the generic one (an unscoped read
is needed to ask for it).
