# Feature Specification: Context engines in the Estate (tree group, list, engine Overview)

**Feature Branch**: `claude/project-thread-h5h0rm` (task TASK-136, card CE-1)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-136. The design is decided: decision record
`docs/decisions/task-135-context-engines.md`, product spec `docs/design/product/SPEC.md` §7.4
(wins over the mock-up `docs/design/context-engines/round-1/option-a.html`), card CE-1 in
`docs/design/context-engines/CARDS.md`. This spec settles what those leave to the build.

It builds on:

- the context-source port (ADR-0015, `packages/core/src/ports/context-source.ts`): `search`,
  `fetch`, `currentVersion`, `capabilities()`;
- the Akashic adapter (`packages/source-akashic`) and the generic `source-mcp` adapter
  (spec 071, `IP_MCP_SOURCES_FILE`, `docs/mcp-sources.md`), wired in `apps/server/src/qa-wiring.ts`
  and `apps/server/src/mcp-sources-wiring.ts`;
- the Estate shell, tree and entity frame (spec 032; `apps/web/app/lib/tree.ts`,
  `apps/web/app/lib/entity-tabs.ts`). The Shares group and share entity (spec 060) are the
  nearest pattern: copy their shape;
- Settings > Sources (spec 071 D8, `apps/web/app/components/settings/sources-section.tsx`), which
  this card retires;
- assist profiles (spec 042, `packages/core/src/app/assist/profiles.ts`).

## Operator answers

- **SPEC §17 Q12 — which engines get a row** (decision card, 2026-12-12 11:00Z): **external
  engines only.** Akashic (when configured) and each `source-mcp` entry get a row. infra-plane's
  built-in sources (the history source, live state, backups, runtime, health, storage, alerts)
  get no row; they stay in the Inbox's "Sources reporting".
- **Already decided (Operator, decision record):** A's structure (tree group, list, entity page);
  Try a search on the Overview (built by TASK-137, not here); capabilities drive the page; two
  instances of one adapter are two engines.

## Decisions this spec makes

- **D1. The engine registry lives in core.** A `ContextEngineService`
  (`packages/core/src/app/engines/`) is built from the configured sources and knows, for each
  engine: `name`, `adapter` (`"akashic" | "source-mcp"`, an open string type so a later adapter
  adds a value, not a code path), `personal`, `kind`, and its `ContextSourcePort`. The server
  wiring passes in only the external engines, tagged with their adapter; built-in sources are
  never passed (Q12). In the demo the scripted document source that stands in for Akashic is
  listed as adapter `akashic` and the fake notes server as `source-mcp`, so the demo shows two
  rows of two adapters.
- **D2. Every engine call is observed and recorded.** The service wraps each engine's port in an
  observing decorator before the port reaches Q&A, so every `search`, `fetch` and
  `currentVersion` call (by answers, by citation checks, later by Try a search) records one
  **engine call**: `engine`, `op` (`search | fetch | version`), `outcome`
  (`ok | failed | timed-out`), `ms`, `at`, `error` (a short code or message with no URL, token
  or header), and `hits` for searches. Records go to the record store under a new type
  `engine-call`, kept 8 days (pruned on write or by the existing retention mechanism if there is
  one; the plan picks). This is the store the list's state and latency read, and the store
  TASK-139's Health tab and unreachable rule read; persisting it means a deploy does not reset
  an engine's state. Recording is fire-and-forget: a store failure never fails the call.
- **D3. State.** Derived from the engine-call records, never stored:
  `not-searched` (no search recorded), `unreachable` (the last 3 searches all failed or timed
  out), `slow` (the median of the last 10 searches is over half the engine's search deadline),
  else `reachable`. The two limits (3 and one half) are the operator's answer to Q14 (11:00Z)
  and live in one config object with those defaults; TASK-139 makes them settings and adds the
  Inbox item. This card only shows the state.
- **D4. API.** `GET /api/engines` (the list) and `GET /api/engines/:engine` (one engine: the
  list row plus the facts the Overview needs: capabilities, last search with outcome and time,
  latency median and p95 over 7 days, runs on). Zod schemas in `packages/contracts` (new
  `engines.ts`). No URL, token, header or secret value in any response, ever: a test asserts it
  against a configured token and URL. `GET /api/settings/sources` and its contract are removed
  with the Settings section (D8).
- **D5. Citations in 7 days.** Counted from the per-answer records (`AnswerRecord`): the number
  of citations whose handle came from the engine, and the share of answers in the window that
  cite the engine at least once. If a citation's engine cannot be told from the stored record,
  the plan says so and adds it from this card on; the column then reads "counting since <date>".
- **D6. Versions column.** From `capabilities()`: `currentVersion: false` → "unknown";
  `versionBasis: "as-indexed"` → "as indexed"; else "exact".
- **D7. "Needs you".** The engine's open Inbox items other than its state. In this card no item
  kind targets an engine yet, so the column reads "nothing"; it reads from the Inbox by entity
  so TASK-139's item appears without editing the list.
- **D8. Settings > Sources is retired.** The section is replaced by one line: "Context engines
  are now in the Estate." with a link to `/estate/engines`. The line shows only when at least one
  engine is configured. Spec 071 D8 (hide the URL) still holds on every screen this card builds;
  the URL first appears on the engine's Settings tab (TASK-141).
- **D9. Tree.** A group **Context engines** (`group:engines`) under the realm, after the Shares
  group. One row per engine: engine icon, name in mono, a "personal" mark, and the top flag
  (`Engine` family: `unreachable` is a flag; `slow` is a flag; `reachable` and `not-searched`
  are not). No engines: no group.
- **D10. Routes.** `/estate/engines` (list) and `/estate/engines/:engine` (layout +
  Overview index route). A new entity kind `engine` in `entity-tabs.ts` with only
  `overview` in this card; TASK-138 adds `retrieval`, TASK-139 `health` and `changes`, TASK-141
  `settings`, each by one list entry. `new` is reserved: no engine may be named `new` (config
  validation refuses it, with a shared error code).
- **D11. Overview in this card.** In SPEC order, the sections this card can fill: **Engine**
  facts card (adapter; what it holds with the personal tag and "a label only: every question
  searches it"; how it reports versions; last search with outcome and time; latency median and
  p95 over 7 days; Runs on reads "Outside the estate. infra-plane sees only its endpoint." until
  TASK-141 adds the setting), **At a glance** (one line per tab that exists; plus the line "This
  engine does not report its corpus." for every engine, since no adapter reports one before
  TASK-143), and **What this engine reports** (the capabilities table: Search, Fetch, Versions,
  one row each, with a `Capability` pill — reported, in part, not reported, unknown — and one
  sentence each; the card's meta names the adapter and `capabilities()`). Try a search is
  TASK-137; the unreachable banner is TASK-139. The header: breadcrumb Estate / Context engines /
  name, engine icon, kind label "Context engine", name in mono, Engine pill, personal tag. No
  Reload action (no adapter reports reload).
- **D12. Answers.** On an answer's Sources line, an engine's name links to
  `/estate/engines/:engine`. An engine that was routed but timed out or failed is named under
  "Not searched" with its reason ("did not answer in time", "failed"); names that are not
  engines (built-in sources) keep their current rendering, unlinked.
- **D13. Design-system additions first.** Before any screen: add to
  `docs/design/design-system/additions-proposal.md` the `Engine` pill family (reachable, slow,
  unreachable, not searched yet), the `Capability` family (reported, in part, not reported,
  unknown), the adapter tag, the engine icon (a lucide icon; the plan picks one not used by
  another entity kind) and the stacking-table rule if not already there. Then implement them in
  `packages/ui` / the pill registry the way earlier families (Check, Capacity) were added, and
  re-run `node scripts/check-tokens.mjs`.
- **D14. Assist profiles.** `estate.engines` (on the list) and `estate.engine` (on an engine
  page; context = the engine's name, adapter, state, capabilities) with read-only suggestions
  only, e.g. "Which engine answered most of last week's questions?", "Why might <name> be slow?".
  No write tool is offered on either profile.
- **D15. Narrow.** Below 700 px the list is stacked rows with column labels (§5.6); the engine
  page's tabs use the frame's existing menu button (§7.2). Nothing new in the frame.

## User scenarios

1. With Akashic and two `source-mcp` engines configured, the operator opens the Estate: the tree
   shows a Context engines group with three rows; `/estate/engines` lists three rows with
   adapter, state, last search latency, versions, citations in 7 days and needs-you. Two entries
   of `source-mcp` show as two rows.
2. With no engine configured, the group is absent and `/estate/engines` says no context engine
   is configured and how to add one (`IP_MCP_SOURCES_FILE`, Akashic's variables; link to
   `docs/mcp-sources.md`).
3. The operator opens an engine: the Overview shows the Engine facts, At a glance and the
   capabilities table; no section needs a capability the adapter does not report.
4. On an answer, an engine's name on the Sources line opens its page; an engine that timed out
   is named under "Not searched" with the reason.
5. Settings no longer lists sources and links to `/estate/engines`.
6. At 390 px the list stacks and the engine page's tabs are the menu button.

## Acceptance criteria (mirror TASK-136's AC 1-5)

1. Three engines configured (Akashic + two `source-mcp`) → three tree rows and three list rows;
   none configured → no group, and the list's empty state.
2. The Overview shows the capabilities table with one row per built capability (search, fetch,
   versions), each from `capabilities()`, and no section that needs an unreported capability.
3. An engine name on an answer's Sources line opens `/estate/engines/:engine`; an engine that
   timed out or failed is named with its reason.
4. Settings no longer lists sources and links to `/estate/engines`; no token, URL, header or
   secret value appears on any engine screen or in any response behind it (asserted by a test).
5. At 390 px the list is stacked rows with labels and the page's tabs are the menu button
   (asserted by an e2e walk at 390 px).

## Out of scope

Try a search (TASK-137), Retrieval (TASK-138), Health, Changes, the Inbox item and banner
(TASK-139), Settings and Remove (TASK-141), Add engine (TASK-142), Corpus and port additions
(TASK-140, TASK-143), Documented by (TASK-144), the "Serves knowledge" card on a stack (needs
the Runs on setting from TASK-141).
