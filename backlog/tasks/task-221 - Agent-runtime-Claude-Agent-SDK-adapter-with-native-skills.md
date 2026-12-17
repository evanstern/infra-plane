---
id: TASK-221
title: 'Agent runtime: Claude Agent SDK adapter with native skills'
status: To Do
assignee: []
created_date: '2026-12-17T22:34:57Z'
labels:
  - skill-jobs
dependencies:
  - TASK-220
ordinal: 199000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137 decision 3. A new AgentRuntimePort adapter over the Claude Agent SDK, run by infra-plane as a worker or reached at an address (config). Installs the skill folder where the SDK loads skills, gives the run only infra-plane's MCP server with the schedule's agent key, maps SDK events to A2A states, input-required on a pending plan. Fixture-tested in CI; live run needs the operator's go-ahead. Model and key by config and secret reference.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Passes the shared runtime contract suite against fixtures
- [ ] #2 A run sees only infra-plane's MCP tools and its skill's files
- [ ] #3 Docs page with config keys, example and how to verify
<!-- AC:END -->
