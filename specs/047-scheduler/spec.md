# Feature Specification: Scheduler

**Feature Branch**: `claude/project-thread-moenit` (task TASK-38)

**Created**: 2026-12-11

**Status**: Draft

**Input**: TASK-38, scoped by ADR-0008 ("scheduling belongs to infra-plane"), ADR-0009 (writes
are gated at the tool), ADR-0011 (record ownership), ADR-0012 and ADR-0014 (one process, one
image), ADR-0022 (capability registry and effect classes), and `docs/design/product/SPEC.md`
§4 (Schedule: a recurring job infra-plane owns, rows on Agents), §10 (Agents page, Schedules
section) and §14.4. Wave-2 runbook, lane A.

## Context

Wave-2 cards need recurring work: host hygiene checks (TASK-42), restore drills (TASK-40),
the weekly digest (TASK-58), drift detection (TASK-60) and expiry checks (TASK-41). ADR-0008
says this work runs from schedules that infra-plane owns, records and audits, and never from
runtime cron. This card builds the scheduler and the Schedules section, and proves it with one
job kind. Later cards each add their own job kind.

## Decisions this spec makes

The card's two open questions are answered from the ADRs, so no operator question is needed.

- **D1. Job model: durable definitions, one in-process ticker.** Schedules and their runs are
  records in the record store, in two new record types, `schedule` and `schedule-run`. Each
  server process runs one ticker that wakes every 30 seconds. It finds the schedules that are
  due, and claims each due slot by advancing the schedule's `nextRunAt` with compare-and-set.
  Two processes can therefore never run one slot twice, and a restart loses nothing.
  - No queue service and no runtime cron. One process, one image (ADR-0012, ADR-0014).
  - Answers the card's question "in-process timer or a durable queue in the record store": both.
    The timer is in-process, and the state it acts on is durable.
- **D2. Lands on its own**, not inside the first slice that needs it. The wave-2 runbook,
  signed off by the operator, orders it first, because five cards wait on it.
- **D3. Cadence.** A schedule repeats either:
  - **every N** minutes, hours or days (at least 5 minutes), or
  - **daily or weekly** at a time of day.
  Times of day are in the deployment's time zone, `IP_TIMEZONE` (an IANA name; UTC when unset).
  There is no cron syntax in this card. A schedule shows its next run in words and as a time.
- **D4. What a schedule runs: a job kind from a job registry in core.**
  - A slice adds a job kind with one module and one line, as the Inbox does with item kinds.
  - A job kind declares an id, a title, a zod input schema, a timeout (default 10 minutes), and
    an effect class.
  - The effect class is **read or record only**. A change never runs from a schedule. A job
    that finds something to change proposes a plan, and the plan waits for approval as every
    plan does (ADR-0009).
  - A run records its outcome, a one-line summary and an optional detail table. It never stores
    secret values.
- **D5. The first job kind: `sources.check`** (read). It probes every configured source the way
  readiness does: the hypervisor, the backup source, each context source and the record store.
  It records which answered and how long each took. It is useful on its own: a source that goes
  quiet overnight shows as a failed run and an inbox item by morning.
- **D6. Missed and overlapping runs.**
  - A schedule whose `nextRunAt` passed while the process was down runs **once** when the
    process starts. It never runs once per missed slot. The run records how late it started.
  - If a slot comes due while the previous run of the same schedule is still running, the slot
    is recorded as **skipped**, with the reason.
  - A run that passes its job kind's timeout is recorded as **failed**, "timed out".
  - On start, a run left `running` by a process that stopped is closed as failed,
    "interrupted by a restart". This matches the plan task-log recovery that is already built.
- **D7. States reuse built families; no new family.**
  - A run uses the **Step** family: pending, running, succeeded, failed, skipped.
  - A paused schedule shows the word "Paused" in muted text with a Pause icon. It is not a pill.
  - The additions-proposal review (§1.1) is therefore not needed.
- **D8. Inbox and Timeline.**
  - New inbox item kind **`schedule.failed`** (This week): "<schedule title>: last run failed".
    It shows the run's summary as evidence, and its action is "Open the schedule".
  - The item clears when a later run of that schedule succeeds.
  - New Timeline event source **`schedule-runs`**: one event per finished run, linked to the
    schedule.
  - Creating, changing, pausing, resuming and deleting a schedule are audited writes, so they
    reach the Timeline through the built audit source.
- **D9. Operations** (registry, ADR-0022):
  - **Read**, offered to agents: `schedule_list` and `schedule_runs`.
  - **Record**, in `OPERATOR_ONLY_OPERATIONS` like the Inbox writes:
    - `schedule_create`, `schedule_update`, `schedule_pause`, `schedule_resume`,
      `schedule_delete` and `schedule_run_now`.
    - Each declares a `preview`.
    - Inverses: pause and resume undo each other; delete has no inverse, so the UI asks for
      confirmation.
  - Agents may read schedules but not change them, until the policy card (TASK-71) says
    otherwise.
- **D10. Where it lives: `/agents`, Schedules section.**
  - The Agents top-bar link becomes available. Until TASK-54 the page holds only Schedules,
    with a line saying runs arrive with the agent runtime.
  - Each schedule is a row (SPEC §10): title, job kind, cadence in words, next run, last run
    pill with its time, and Paused when paused. The row expands to show the last 10 runs, each
    with its Step pill, start time, duration, summary and lateness.
  - Actions: New schedule (a form), Edit, Pause or Resume, Run now, Delete (with confirmation).
- **D11. Assist profile.** The panel's base context names the Schedules view. No new profile
  (TASK-94 owns profiles).

## User Scenarios & Testing

### User Story 1: Create a schedule and see it run (P1)

The operator opens Agents, adds "Check sources every 15 minutes" (job `sources.check`, every
15 minutes), and within one tick sees a running run, then a succeeded run with "4 of 4 sources
answered".

**Acceptance scenarios**

1. **Given** no schedules, **When** the operator saves the form, **Then** the row shows the
   next run time, and an audit event records who created it.
2. **Given** a due schedule, **When** the ticker wakes, **Then** exactly one run starts. With
   two server processes, still only one run starts.
3. **Given** a running run, **When** it finishes, **Then** the row's last-run pill reads
   succeeded or failed, and the Timeline shows the run.

### User Story 2: A failing schedule reaches the Inbox (P1)

A source stops answering. The next `sources.check` run fails, an inbox item appears under This
week with the run's summary, and it clears after a later run succeeds.

### User Story 3: Pause, resume, run now, delete (P2)

Pause stops future runs and shows Paused, and Resume restores them. Run now starts a run at
once without moving the cadence. Delete asks for confirmation and removes the schedule. Its
past runs stay on the Timeline.

### User Story 4: Restart safety (P2)

The process stops for an hour. On start, each overdue schedule runs once, and records how late
it was. A run that was running when the process stopped shows failed, "interrupted by a
restart".

### Edge cases

- An interval under 5 minutes, an unknown job kind, or input that fails the job's schema is
  refused with the shared `bad-input` code and a field message.
- Changing a schedule's cadence recomputes its next run from now.
- An invalid `IP_TIMEZONE` stops startup with a clear message.
- Deleting a schedule while a run is running lets the run finish and record its outcome.
- An agent key that calls a schedule write gets `forbidden`.

## Requirements

### Functional

- **FR-001** Schedules and runs are stored as `schedule` and `schedule-run` records, and the
  routing check requires conditional writes for both.
- **FR-002** One ticker per process claims due slots by compare-and-set, so no slot runs twice
  (D1, D6).
- **FR-003** Cadences follow D3. Next-run times are computed in `IP_TIMEZONE`.
- **FR-004** A job registry in core holds job kinds as D4 describes. It refuses a change-effect
  job kind at startup.
- **FR-005** `sources.check` is registered and works with the fake adapters (D5).
- **FR-006** Missed, overlapping, timed-out and interrupted runs behave as D6 describes.
- **FR-007** Runs use the Step family, and Paused is plain text (D7).
- **FR-008** `schedule.failed` inbox kind and `schedule-runs` Timeline source exist (D8).
- **FR-009** The operations, effect classes, previews and inverses follow D9. Writes are
  audited and operator-only.
- **FR-010** `/agents` shows the Schedules section with the row, the expansion and the actions
  of D10, and the Agents link is available in the top bar and the command bar.
- **FR-011** The MCP golden fixture gains the two read tools and no write tool.

### Key entities

- **Schedule**: id, title, job kind, job input, cadence, enabled, nextRunAt, lastRunId,
  createdBy, version.
- **Schedule run**: id, schedule id, job kind, state (pending, running, succeeded, failed,
  skipped), scheduledFor, startedAt, finishedAt, lateBy, summary, detail rows, error code.

## Success Criteria

- **SC-001** In a test with two tickers over one store, 100 due slots produce exactly 100 runs.
- **SC-002** A schedule every 5 minutes runs within 35 seconds of its slot in the demo stack.
- **SC-003** After a simulated outage of 12 slots, the schedule runs once, not 12 times.
- **SC-004** A failed `sources.check` puts one item in the Inbox, and the next success removes it.
- **SC-005** No schedule can run a change: the registry refuses one at startup, and a test
  proves it.

## Assumptions

- The deployment runs one server process today. D1 still holds with more than one.
- TASK-54 later adds an `agent.run` job kind, whose effect class follows the answer to SPEC §17
  Q1. This card does not decide it.
- Screenshots: `/agents` at 1440 (light, dark) and 390, the expanded row, and the form.
