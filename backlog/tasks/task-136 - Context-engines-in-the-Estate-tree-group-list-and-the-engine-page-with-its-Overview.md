---
id: TASK-136
title: >-
  Context engines in the Estate: tree group, list, and the engine page with its
  Overview
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T10:44:29Z'
updated_date: '2026-12-12T12:51:38Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies: []
ordinal: 127000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sees every context engine in the Estate. A tree group "Context engines" sits under the realm beside the shares, `/estate/engines` lists each engine (adapter, state, last search latency, version reporting, citations in 7 days, flags), and each engine has an entity page whose Overview holds its facts, one line per other section, and the capabilities table read from the adapter's `capabilities()`. An engine name on an answer's Sources line links to its page, and an engine that was not searched is named with the reason. The Sources section of Settings is replaced by one line that links to the list. The design-system proposals the screens need (Engine and Capability families, tag, engine icon, stacking table) go into the additions proposal first. The assist profiles `estate.engines` and `estate.engine` ship with read-only suggestions.

**Depends on.** TASK-97 (shell, tree, entity frame; done), TASK-49 (`source-mcp`, Settings > Sources; done).

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-1 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 With Akashic and two `source-mcp` engines configured, the tree group and the list show three rows; two instances of one adapter show as two rows. With no engine configured the group is absent and the list says so.
- [x] #2 The engine page's Overview shows the capabilities table with one row per capability the port defines today (search, fetch, versions), each from `capabilities()`, and no section that needs a capability the adapter does not report.
- [x] #3 An engine name on an answer's Sources line opens `/estate/engines/:engine`; an engine that timed out or was not searched is named on the line with its reason.
- [x] #4 The Settings page no longer lists sources and links to `/estate/engines`; no token and no secret value appears on any engine screen or in any response behind it.
- [x] #5 At 390 px the list is stacked rows with labels and the page's tabs are the menu button.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 082 (specs/082-context-engines-estate). Q12 answered: external engines only. Implementation dispatched to sonnet-implementer per AGENTS.md tiers.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented spec 082 on task-136-wip (commits T001, T002-T005, T006-T014, lint fix). Engine registry and observing decorator in packages/core/src/app/engines (engine-call ring of 500 per engine, 8-day read window, state derived on read: not-searched / unreachable after 3 failed / slow over half the deadline). GET /api/engines and /api/engines/:engine; Settings > Sources retired (API, contract, wiring removed), Settings shows one link line; tree group, list (table + stacked rows below 700 px), engine Overview, Sources-line links and 'Not searched' reasons, assist profiles estate.engines / estate.engine. Citation engine is known from HandleEntry.source, so no record change. Deviations in specs/082-context-engines-estate/deviations.md. Proof: turbo run lint lint:root boundaries tokens build typecheck test eval:demo green (316 tasks; core 2491, web 1056, server 886, contracts 482, ui 393 tests); e2e on the prod stack with local Postgres: engines, mcp-sources, qa, gallery, history, provenance, evals, assistant-panel specs pass; no-URL/token asserted in apps/server/test/engines-api.test.ts.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

served= is the implementer's own report: the subagent transcript is not readable from this cloud container.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Haiku dispatch: drift-check redaction test time bomb (fixed NOW 2026-12-12T12:00Z vs real-clock terraform deadlines) broke main CI from 12:10Z; fixed on this branch.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Haiku dispatch: alerts-routing test planted 'abc' as a secret, which random UUID record ids can contain; CI failed on it at e4b3b453. Marker changed.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Context engines in the Estate (spec 082): engine registry + observed engine-call ring in core, /api/engines, tree group, /estate/engines list, engine page with Overview (facts, at a glance, capabilities), Sources-line links and Not searched reasons, Settings > Sources retired to a link, Engine/Capability pill families, read-only assist profiles. Q12: external engines only.
<!-- SECTION:FINAL_SUMMARY:END -->
