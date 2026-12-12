# Tasks: Alerts and silent-failure detectors (spec 059, TASK-68)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/surfaces.md`,
`quickstart.md`. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read plan, research, data model and contract first; do not change
  them; record deviations in `deviations.md`.
- Commit per task as `TASK-68 T0NN: …`. Never push, rebase, or run backlog commands.
- No e2e locally. Never contact a real notifier, sender, monitor or host. Placeholders only
  (`example.internal`); no real host names or `vm-1NN` strings. `pnpm check` and
  `bash scripts/check-denylist.sh` before finishing. Tick tasks here.
- Follow the patterns of spec 045 (health): ports in `packages/core/src/ports`, contract suites in
  `packages/core/test/contract`, adapters as packages with fixture-server tests, wiring in
  `apps/server/src/*-wiring.ts`, routes in `apps/api/src/api`.

## Phase 1: Decision, contracts, ports

- [x] T001 docs/adr/0029-alert-intake-and-notifier-ports.md (Accepted; extends ADR-0005, ADR-0011, ADR-0027; cites the runtime-neutral rule and several notifier instances) and README index
- [x] T002 [P] packages/contracts/src/alerts.ts: wire schemas, `IP_ALERTS_FILE` config schema (durations as `5m`/`2h`), registry codes; timeline kinds `alert.fired`, `alert.resolved`, `notification.sent`; health check kind `detector`; tests
- [x] T003 Port types alert-intake.ts and notifier.ts per research R2; contract suites; record types `alert`, `alert-group`, `heartbeat`, `notification` in core and both stores

## Phase 2: Adapters

- [x] T004 [P] packages/alerts-intake: `generic` and `alertmanager` formats, fixtures (firing, resolved, malformed, oversize), contract suite
- [x] T005 [P] packages/notifier-fake: records sends, control to fail or slow, contract suite
- [x] T006 packages/notifier-gotify: fixture-server tests then adapter per research R1 (markdown, click URL, priority by severity; 401 → Forbidden)

## Phase 3: Core alerts

- [x] T007 Placement (R3) tests then implementation
- [x] T008 Dedupe and grouping (R4), including down-check folding, tests then implementation
- [ ] T009 Routing (R5) and the delivery queue with backoff and `notification` records, tests then implementation
- [ ] T010 Alert service: intake, stale resolution, evaluation loop, group views; tests

## Phase 4: Core detectors, operations, timeline, Q&A

- [ ] T011 Detector kind registry and `heartbeat`, `activity`, `freshness` (R6); tests per kind
- [ ] T012 Detector service as `CheckSourcePort` named `detectors`; joins the health service; tests
- [ ] T013 Operations `list_alert_groups`, `get_alert_group`, `list_detectors`; golden tool list; tests
- [ ] T014 Timeline source for the three kinds; packages/source-alerts live context source; tests

## Phase 5: Server and API

- [ ] T015 Config `IP_ALERTS_FILE` (validated; secrets from named env vars), `IP_ALERTS=fake` demo; wiring; demo compose
- [ ] T016 Routes per contract (intake and heartbeat with token, size limit, rate limit; reads; test-send operator-only); tests

## Phase 6: Web, Inbox, e2e, docs

- [ ] T017 Inbox kind `alert.group` with evidence body; `check.down` skips grouped checks; tests
- [ ] T018 Settings "Notifications" section; tests; screenshots 1440/390 light/dark
- [ ] T019 e2e/alerts.spec.ts (quickstart 2, 3, 5, 6)
- [ ] T020 docs/alerts.md (file format, Gotify and Alertmanager sender setup) and README; biome format docs
