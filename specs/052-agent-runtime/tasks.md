# Tasks: Agent-runtime port and the first adapter

## Phase 1: Port, fake, run service, API

- [x] T001 Contracts: run states, events, run and runtime views, start request; tests
- [x] T002 Core port `agent-runtime.ts` and `packages/agent-runtime-fake` (scripted runs,
      including one that calls plan_change); boundary check covers the new packages
- [x] T003 Core runtimes service: configured runtimes as records, key issued once via agent keys
      with the agent tool set, API key by env or secret name only
- [x] T004 Core run service and follower: start (idempotent), list, get, cancel, bounded events,
      plan.proposed -> input-required, plan approve/reject/expire resumes the run
- [x] T005 Inbox kind `run.waiting` (This week) through the item-kind registry
- [x] T006 API routes and audit; server wiring by configured kind; demo stack uses the fake

## Phase 2: Hermes adapter

- [x] T007 `packages/agent-runtime-hermes`: submit with Idempotency-Key, get, SSE events,
      stop, capabilities, resume via previous_response_id; status and event mapping; fixture
      tests only

## Phase 3: Web and UI

- [x] T008 packages/ui: Run family pill and tool row; gallery; tests
- [x] T009 Web: Agents page, run page (events, tool rows, plan link, waiting notice, Cancel)
- [ ] T010 Web: Settings > Agent runtimes (add, key shown once, revoke); "Check this VM" on the
      VM page with the "starts a run" mark, disabled with a reason when no runtime exists
- [ ] T011 e2e: start, follow, plan pause, approve, complete with the fake runtime; inbox item
- [ ] T012 Screens: Agents page, run page waiting and completed, Settings runtimes; 1440 and
      390; light and dark
- [ ] T013 Biome, `pnpm check`, token check, deny-list
