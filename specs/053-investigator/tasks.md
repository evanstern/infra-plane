# Tasks: Investigator agent

## Phase 1: Core, MCP, API

- [x] T001 Contracts: run kind and subject, hypothesis, runbook ref, untrusted envelope,
      runtime role; tests
- [x] T002 Core: `agent.investigator` tool set; runtime role on add issues the key with it
- [x] T003 Core: untrusted envelope on get_workload_logs, get_task_log and the new document
      tools (agent and chat surfaces); tests on every listed tool
- [x] T004 Core: `find_runbook`, `get_document` over the context-source port;
      `report_hypothesis` scoped to the caller runtime's own open run; bounds
- [x] T005 Core: `startInvestigation` (template, subject, one open per subject, needs an
      investigator runtime); `start_investigation` operation for chat with confirmation
- [x] T006 MCP investigator golden file; default golden unchanged; fake `investigate` script;
      API routes; tests for SC2

## Phase 2: Web and UI

- [x] T007 Web: Investigate on alert inbox items; Settings role choice; run page Hypotheses,
      Runbook loaded, subject; kind on the Agents page
- [x] T008 Chat: `start_investigation` offered with the "starts a run" mark, confirmation,
      link to the run
- [x] T009 e2e: investigate a check.down item to a hypothesis and a proposed plan
- [x] T010 Screens: run page with hypotheses and runbook, inbox item with Investigate, Settings
      role; 1440 and 390; light and dark
- [x] T011 Biome, `pnpm check`, token check, deny-list
