# Implementation Plan: Scheduler

**Spec**: [spec.md](spec.md) · **Task**: TASK-38 · **Spec number**: 047

## Technical context

TypeScript monorepo (ADR-0020). Core holds the domain and the services, apps/api the HTTP
routes, apps/server the composition root, apps/web the React Router 8 SSR UI, and
packages/contracts the zod schemas and error codes (ADR-0021). The patterns to follow are
already built:

- **Records and routing**: `packages/core/src/ports/record-store.ts` (`RecordType`),
  `packages/core/src/app/startup-checks.ts` (`REQUIRED`), `apps/server/src/record-types.ts`.
  `inbox-disposition` is the most recent example of a new record type; it needed no migration.
- **Registry**: `packages/core/src/app/operations/` (`inbox.ts` for record ops with `preview`
  and `inverse`, `tool-sets.ts` for `OPERATOR_ONLY_OPERATIONS`), MCP golden fixture
  `apps/server/test/fixtures/mcp-tools-list.golden.json` (regenerate with `UPDATE_GOLDEN=1`).
- **Inbox kinds**: `packages/core/src/app/inbox/kinds.ts` + `kinds/*.ts`;
  web evidence bodies in `apps/web/app/components/inbox/evidence-bodies.ts`.
- **Timeline sources**: `packages/core/src/app/timeline.ts` (`EventSource`),
  `timeline-audit.ts`, `timeline-backups.ts`.
- **Source probes**: `apps/server/src/readiness.ts` and the Inbox Quiet panel's
  "sources reporting" check; reuse, do not duplicate, the probing code where possible.
- **Clock**: every service takes `clock: () => Date`; the ticker takes the clock and a
  `setInterval`-like timer so tests drive time.
- **Web**: `apps/web/app/lib/sections.ts` (flip `agents` to available), `routes.ts`, a
  `handle.view` on the new route, Step family pills from `packages/ui`.

## Design

### Core (`packages/core/src/app/scheduler/`)

- `cadence.ts`: types `every { n, unit }`, `daily { at }`, `weekly { day, at }`; `nextRunAt(cadence,
  after, timeZone)`. Use `Intl.DateTimeFormat` to resolve wall-clock times in the zone. No new
  dependency unless the plan's implementer shows Intl cannot do it.
- `jobs.ts`: `JobKind { id, title, input: ZodType, timeoutMs, effect: "read" | "record", run(ctx,
  input) => { outcome, summary, rows? } }`; `JOB_KINDS` list; `createJobRegistry` refuses any
  other effect (FR-004, SC-005).
- `jobs/sources-check.ts`: probes given as a port-like list `{ name, probe(deadline) }`.
- `service.ts`: `createSchedulerService({ store, clock, jobs, timeZone, audit })` with list,
  get, runs(scheduleId, page), create, update, pause, resume, delete, runNow, and `tick()`.
  `tick()` queries enabled schedules with `nextRunAt <= now`, claims each by compare-and-set
  (advance `nextRunAt`, set `lastRunId`), writes a `schedule-run` (pending → running →
  outcome), applies the overlap rule, and enforces the timeout. `recover()` closes runs left
  running and is called once at start.
- `ticker.ts`: `startTicker({ service, intervalMs: 30_000, timer })` returning `stop()`;
  wired in `apps/server/src/index.ts` and stopped on shutdown (see `drain.ts`).
- Inbox kind `kinds/schedule-failed.ts`; Timeline source `timeline-schedules.ts`.
- Operations `operations/schedules.ts` (D9) registered in `operations/index.ts`; the six
  writes in `OPERATOR_ONLY_OPERATIONS`.

### Contracts and API

- `packages/contracts/src/schedules.ts`: schedule, run, cadence and create/update bodies.
- `apps/api`: `GET /api/schedules`, `GET /api/schedules/:id`, `GET /api/schedules/:id/runs`,
  `POST /api/schedules`, `PATCH /api/schedules/:id`, `POST /api/schedules/:id/{pause,resume,run}`,
  `DELETE /api/schedules/:id`. Writes go through the operation layer so they are audited.
- Config: `IP_TIMEZONE` parsed in `apps/server/src/config.ts`; invalid zone fails startup.

### Web

- Route `/agents` (`routes/agents.tsx`) with the Schedules section; components under
  `components/schedules/` (row, run list, form, delete confirmation). Step pills for runs.
- `sections.ts`: Agents available. Command bar picks it up from sections.
- Inbox evidence body for `schedule.failed`.

## Testing

- Core unit tests with a fake clock and the in-memory store: cadence math across DST and zones,
  claim race (two services, one store: 100 slots → 100 runs), catch-up once, overlap skip,
  timeout, recovery, registry refusing a change effect, previews and inverses.
- API tests for each route, including `forbidden` for an agent key on writes and `bad-input`.
- Web tests for the section, row expansion, the form's validation and the confirmation.
- `e2e/schedules.spec.ts` (CI only): create a 5-minute schedule, Run now, see a succeeded run,
  pause, delete. Sign in with `returnTo=/agents`.
- Screenshots in `specs/047-scheduler/screens/`.
