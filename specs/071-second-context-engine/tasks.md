# Tasks: A second context engine

## Phase 1: Adapter, config, opt-in in core

- [x] T001 `source-mcp` adapter (search, fetch, versions, deadlines, caps); tests on an in-process server
- [x] T002 Fake search/fetch server with demo notes
- [x] T003 Config file `IP_MCP_SOURCES_FILE`, zod validation, wiring; fake under `IP_FAKE_SOURCE`
- [x] T004 Core personal opt-in: request field, enforcement (operator only), record; agents, schedules and evals never opt in; tests

## Phase 2: UI, evals, docs

- [x] T005 Contracts and API: request field, answer view, `GET /api/settings/sources`
- [x] T006 Web: personal-sources toggle in Ask and the panel; Settings > Sources table
- [x] T007 Demo golden cases (on and off); `pnpm eval:demo`
- [x] T008 Docs: `docs/mcp-sources.md`, deploy variables
- [x] T009 e2e; screens 1440 and 390, light and dark; Biome, `pnpm check`, token check

## Phase 3: Per-deployment personal sources (operator's answer, 2026-12-12)

- [ ] T010 Remove the per-question opt-in: `personalSources` request field, operator-only
      filter, `sources.optedIn`, the composer toggle, golden-case `personalSources` and the off
      case; a configured personal source is searched for everyone; `personal` stays a label
      (Settings > Sources, "(personal)" on the Sources line); update docs, plan, e2e, screens
- [ ] T011 Merge main (TASK-50 merged state); `pnpm check`, eval:demo, token check
