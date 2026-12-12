# Context engines, design round 1: brief

Task: TASK-135. Opened 2026-12-12 on the operator's word: "I'd like to see a list of Context
Engines in the Estate list. For example, Akashic and OpenBrain. We probably need to do a design
round for how those would show up and what management pages might look like for them."

## What is true today

- infra-plane answers from **context sources** behind one port (ADR-0007, superseded by
  ADR-0015): `capabilities()`, `search(query, deadline)`, `fetch(id, deadline)`,
  `currentVersion(ref, deadline)`. A **context engine** is an external system that serves one or
  more of those sources: Akashic (its own adapter), and any server speaking the MCP search/fetch
  convention through the generic `source-mcp` adapter (TASK-49, `docs/mcp-sources.md`). Open
  Brain, the operator's personal memory server, is the first of those.
- Engines are configured as data (`IP_MCP_SOURCES_FILE`, Akashic's env). `personal` is a label
  only: every configured source is searched for everyone (operator answer, 2026-12-12).
- The only screen today is **Settings > Sources** (read-only list, `GET /api/settings/sources`)
  and the Sources line on each answer. TASK-96 placed engines in Settings ("sources and
  engines", SPEC.md §12) and gave them no screen of their own. This round reopens that.
- The Estate is the structure (SPEC.md §5.5, §7): tree levels realm, node, VM, stack, service;
  shares grouped under the realm by storage instance; entity pages with fixed-order tabs, at
  most eight; reports are one concern across the estate.
- Related cards: TASK-52 answer-quality evals (golden set, citation precision), TASK-53
  knowledge capture (writes lessons and decisions to an engine, as artifacts, after approval),
  TASK-4 (whether infra-plane writes records back to engines), TASK-80 knowledge graph view,
  TASK-114 (retrieval misses notes about a named entity), TASK-113 (adapter config editable in
  app, layered over files, secrets only by reference).
- Akashic itself (github.com/evanstern/akashic, README) has repos with sync state and parsers,
  a knowledge store, stored documents, `list_repos`, `reload_data`, `get_repo_map`, Prometheus
  `/metrics`. A generic MCP engine offers only search and fetch.
- Akashic is also a **workload**: it runs as a stack on a VM. Open Brain may run outside the
  estate entirely.

## Rules every option obeys

- **Capabilities drive the page.** (Operator design rule, `integration-design-rules`.) A page
  shows a section only when the engine's adapter reports it can fill it. Never assume Akashic's
  features. Draw both engines, so the reviewer sees the rich page (Akashic) and the thin page
  (Open Brain over `source-mcp`) side by side, plus one engine that is **unreachable**.
- **Several adapters, several instances.** Two Akashic instances or three MCP engines must fit.
  Adding an engine is configuration; the page shows where each setting comes from (file, env,
  in app) and edits in app layer over the file (TASK-113). Tokens appear only as a secret
  reference name, never a value.
- **Every write is a plan.** Reload or resync, add or remove an engine, change its config,
  send a capture: "makes a plan" and opens the plan page. Nothing writes on click (ADR-0009).
- Signal design language and tokens as built; the confirmed product mock-up
  (`docs/design/product/confirmed/`) is the frame: header, top bar, Estate tree, entity page
  header and tabs, assistant panel. No option changes the frame.
- Placeholders only (`example.internal`, `vm-example-03`). Public repository.

## The question

Two things are open: **where engines live in the Estate**, and **what an engine's management
page holds**.

### A. Engines as an Estate group

A new tree group **Context engines** under the realm, beside Shares, one row per engine with its
top flag. `/estate/engines` lists them (a table: name, adapter, personal, state, last search
latency, version reporting, citations in the last 7 days). Each engine is an entity page with
the standard frame and engine tabs: **Overview**, **Corpus** (what it indexes: for Akashic,
repos with sync state, parsers, indexed commit, knowledge and document counts; for an MCP
engine, "this engine does not report its corpus" plus a sample search), **Retrieval** (citations
over time, share of answers it contributed to, stale and gone citations, timeouts, eval results
from TASK-52), **Health**, **Changes**, **Settings**. If Akashic runs in the estate, the engine
page links to the stack and service that run it, and the service page links back.

### B. Engines as a knowledge lens of the Estate

Engines are not entities in the tree. The Estate page gains a second view beside the coverage
matrix, **Knowledge**: a matrix of engines as rows and capability columns (Reachable, Search,
Versions, Corpus, Freshness, Citation quality, Personal), each cell a compact pill as in the
coverage matrix. The management page is a full-width report-style page per engine, with
sections instead of tabs, and a **Try a search** box at the top that runs one query against this
engine alone and shows the ranked hits, so the operator can judge an engine directly.

### C. Engines on the workload, knowledge on the service

The engine attaches to what runs it. Akashic's **service page** gains an **Engine** tab (the
eighth-tab cap applies; show what folds). An engine with no workload in the estate (Open Brain
hosted elsewhere) appears in a tree group **External engines**. The Estate tree shows a small
"engine" mark on any service that serves knowledge. The management content is the same as A's
but split: workload concerns (health, logs, backups of its database) stay on the service tabs;
knowledge concerns (corpus, retrieval, settings) live on the Engine tab.

Each option also answers, and the report compares:

1. **Matrix.** Does the coverage matrix's "Documented" column say which engine documents a
   service? Draw the hover or drill-down.
2. **Assistant panel.** On an engine page, the "Here I can" set (for example "Why didn't you
   cite Open Brain for X?", "Search only Akashic for vm-example-03", "Resync the infra repo"
   (makes a plan)).
3. **Ask Sources line.** An engine name on an answer's Sources line links to the engine page.
4. **Adding an engine.** An "Add engine" action: pick an adapter, fill its form (from the
   adapter's own schema), verify with a test search, then it makes a plan. Draw the form for
   `source-mcp`.
5. **Capture.** Where TASK-53's captured items for an engine are seen (a queue section, or the
   Inbox only).

## Screens to draw per option

At 1440 light, and the main list plus one engine page at 390 dark:

1. Where engines appear in the Estate (tree, list or lens).
2. Akashic's management page: overview and its corpus.
3. Open Brain's page (the thin one), and one unreachable engine's state.
4. Retrieval quality for one engine.
5. Settings for one engine, with sources of each value and the secret reference.
6. Add engine (A draws it fully; B and C may reference A's).

## Deliverables

- `docs/design/context-engines/round-1/option-a.html`, `option-b.html`, `option-c.html`, and
  `index.html` comparing them, built like the product rounds (a `build.mjs`, sources in `src/`,
  real Signal tokens from `packages/ui/src/styles/tokens.css`, no dependencies), each switchable
  between light and dark, with #fragment links between screens (no query strings).
- Screenshots of each option's main screens in light at 1440 and the 390 dark list.
- `REPORT.md`: per option, strengths, risks, what new port capabilities it needs (for example
  `corpus()`, `stats()`, `reload()` on the context-source port, or reading Akashic's `/metrics`)
  and which cards it would create. The orchestrator recommends; the operator picks.
