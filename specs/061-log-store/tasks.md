# Tasks: Central log store and log queries (spec 061, TASK-67)

**Input**: `spec.md`, `plan.md`, `research.md`, `contracts/surfaces.md`, `quickstart.md`.
**Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read plan, research and contract first; do not change them;
  record deviations in `deviations.md`.
- Commit per task as `TASK-67 T0NN: …`. Never push, rebase, merge or run backlog commands.
- No e2e locally. Never contact a real store or LLM. Placeholders only (`example.internal`); no
  real host names or `vm-1NN` strings. Lockfile: never re-resolve (see the dispatch prompt).
- Follow spec 045's patterns (ports, contract suites, fixture servers, wiring) and spec 044's
  runtime-logs (redaction, 4 KB cut, LogStream).

## Phase 1: Decision, contracts, port, adapters

- [x] T001 docs/adr/0033-log-query-port.md (Accepted; extends ADR-0005, ADR-0007, ADR-0026; read-only; Q-B) and README index
- [x] T002 packages/contracts/src/logs.ts (wire, config, codes); tests
- [x] T003 Port log-query.ts (R1); contract suite
- [x] T004 [P] packages/logs-fake with control and demo lines on demo entities (some patterns new today, one rising)
- [x] T005 packages/logs-victoria: compile tests, fixture-server tests, adapter (R2)

- [x] T005a Grouped selectors (`LabelSelector[][]`, research R1 as amended): port type, contract suite, logs-fake and logs-victoria compile
- [x] T005b packages/logs-loki: LogQL compile tests, fixture-server tests, adapter (R2b)

## Phase 2: Core

- [x] T006 Entity mapping (R3) tests then implementation
- [x] T007 Log service: query, native, count, redaction and cut (shared with runtime-logs), limits, unreachable naming; tests
- [x] T008 Patterns and new-since (R4); tests
- [x] T009 Draft (R5, R6) with the LLM port and the fake LLM; SC-002's ten questions; tests
- [x] T010 Operations (`query_logs`, `count_logs`, `log_patterns`, `draft_log_query`, operator-only `query_logs_native`); golden tool list; packages/source-logs; tests

## Phase 3: Server, API, web, e2e, docs

- [ ] T011 Config `IP_LOGS_FILE`, `IP_LOGS=fake`; wiring; demo compose
- [ ] T012 Routes per contract; tests
- [ ] T013 Logs report with question box, fields, native query, count chart, LogStream; New since yesterday tab; tests; screenshots 1440/390 light/dark
- [ ] T014 Logs tabs (node, VM; store mode on stack and service with the runtime toggle); log block "Open full size"; Settings row; tests
- [ ] T015 e2e/logs.spec.ts (quickstart); docs/logs.md (file format, sample collector setup for Loki, Loki and VictoriaLogs notes) and README
