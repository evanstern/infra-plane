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
