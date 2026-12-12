# Tasks: Weekly ops digest

## Phase 1: Core, job, API

- [ ] T001 Contracts: agent-report schema, report views; record type `agent-report`; tests
- [ ] T002 Core: gather the five sections through existing services, with source refs, dedup
      and bounds; tests with fakes
- [ ] T003 Core: summarize through the LLM port with citations, drop uncited sentences, no-model
      path; tests
- [ ] T004 Core: report service and `digest.weekly` job kind (effect record) in JOB_KINDS;
      timeline source for reports
- [ ] T005 API routes and audit; server wiring

## Phase 2: Web

- [ ] T006 Web: Reports section on Agents, report page with citation chips and fact links,
      suggested weekly schedule, Write now, Timeline row
- [ ] T007 e2e: Write now, open from Reports and from the Timeline
- [ ] T008 Screens: Reports section and report page; 1440 and 390; light and dark
- [ ] T009 Biome, `pnpm check`, token check, deny-list
