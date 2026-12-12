# Tasks: Context engines in the Estate (spec 082)

## Phase 1: Design-system additions (D13, before any screen)

- [x] T001 Additions proposal §5a (Engine and Capability families, adapter tag, engine icon,
      stacking table); families in `states.ts`; gallery section and count; token check

## Phase 2: Core, contracts, wiring

- [x] T002 Contracts `engines.ts` (states, summary, detail, reserved names) and the
      `estate.engines` / `estate.engine` assist ids; `engine-call` record type and startup check
- [x] T003 Core engine service: registry, observing decorator, call ring, state derivation,
      latency, citations per engine, needs-you from the Inbox; unit tests
- [x] T004 Server wiring: `engines` in `buildQaPorts`, `withEngines`, `/api/engines` routes,
      `new` reserved in the MCP sources config; tests including "no URL or token on the wire"
- [x] T005 Retire Settings > Sources: remove `/api/settings/sources`, its contract and wiring

## Phase 3: Screens

- [x] T006 Tree group and `engine` row (icon, personal mark, Engine flag); `engine` entity kind
      with only the Overview tab; routes, views and assist ids
- [x] T007 The list (table and stacked rows, empty state) and the engine Overview (facts, At a
      glance, capabilities table)
- [x] T008 The answer's Sources line: engine names link, "Not searched" with the reason
- [x] T009 Settings: one line with a link, shown only with an engine
- [x] T010 Assist profiles `estate.engines` and `estate.engine` (read-only suggestions)

## Phase 4: Proof

- [x] T011 Web tests (tree, list, Overview, Sources line, Settings, lib)
- [x] T012 e2e walk `e2e/engines.spec.ts` (list, engine page, Settings link, 390 px); update the
      Settings, Sources-line and gallery specs
- [x] T013 Docs `docs/mcp-sources.md`; plan, tasks and deviations
- [x] T014 `pnpm check`, token check, denylist; board notes and acceptance criteria
