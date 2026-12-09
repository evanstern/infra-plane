# Feature Specification: Timestamps on live task-log lines

**Feature Branch**: `task-11-log-timestamps`

**Created**: 2026-12-09

**Status**: Draft

**Input**: Backlog TASK-11, a follow-up from TASK-9 (PR #7). FR-016 of
`specs/002-design-system` asks for log timestamps. The log stream component renders a time
column when a line carries a time, but the server's task-log line events
(`GET /api/plans/:id/log`, server-sent events) carry only `{step, n, text}`. The live plan page
therefore shows no timestamps; only the `/design` gallery does.

## Context

The hypervisor gives no per-line time: the Proxmox task log returns rows `{n, t}` with `t` the
text. Today the log is read only on demand, by the plan page's event stream and by the MCP tool
`get_task_log`, straight from the hypervisor. The apply loop already polls the task's status
until the task ends.

**Decision (operator checkpoint OC-1, 2026-12-09): capture during apply.** The apply loop also
pulls new log lines on each status poll and stores them with the server's receive time. Live
viewers, replays and late viewers read the stored lines with their original times. The rejected
options were stamping on first read (the time would be the first viewer's, not the task's) and
accepting the gap (amending FR-016).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See when each log line arrived while a plan applies (Priority: P1)

The operator approves a plan and watches it apply. Each log line appears with the time the
server received it from the hypervisor.

**Why this priority**: timing is how the operator judges whether a long step is progressing or
stuck.

**Independent Test**: in the demo stack, approve a plan whose task writes several lines over a
few seconds. The plan page's log shows a time column, and the times increase.

**Acceptance Scenarios**:

1. **Given** a plan applying, **When** the hypervisor task writes a line, **Then** the plan page
   shows that line with a time no earlier than the step's start and no later than the next status
   poll after the line was written.
2. **Given** a plan applying, **When** an agent calls `get_task_log`, **Then** each returned line
   carries the same time the plan page shows.

---

### User Story 2 - A reload or a late viewer sees the original times (Priority: P1)

The operator reloads the plan page during or after the apply, or opens it hours later. The log
replays with the times the lines were first received, not the time of the replay.

**Why this priority**: without it, a replayed log claims every line happened at once, which is
worse than no time at all.

**Independent Test**: apply a plan, wait one minute, reload the page. Every line's time is
earlier than the reload by at least one minute and matches the time shown before the reload.

**Acceptance Scenarios**:

1. **Given** an applied plan, **When** the page is reloaded, **Then** each line shows the time
   recorded during the apply.
2. **Given** an applied plan nobody watched, **When** the operator opens it later, **Then** each
   line shows the time recorded during the apply.

---

### User Story 3 - Older plans and capture gaps degrade honestly (Priority: P3)

A plan applied before this change, or a step whose log the server could not capture, still shows
its log, without times.

**Why this priority**: history must stay readable; a missing time is shown as missing, never
invented.

**Independent Test**: read the log of a plan whose step has no stored log. The lines come from
the hypervisor as today, with no time, and the page shows no time column for them.

**Acceptance Scenarios**:

1. **Given** a step with no stored log and a reachable hypervisor, **When** the log is read,
   **Then** the lines come from the hypervisor with no time.
2. **Given** a stored log marked complete, **When** it is read, **Then** the hypervisor is not
   asked for that step's log.
3. **Given** a stored log not marked complete, **When** it is read, **Then** the stored lines come
   with their times, followed by any newer lines from the hypervisor without times.

### Edge Cases

- A log read fails during the apply: the apply continues, the outcome is unaffected, and the next
  poll resumes from the last stored line.
- Lines written between the last status poll and the task's end: the loop drains the log once
  more after the final status, so the stored log is complete.
- Several lines received in one poll share that poll's receive time.
- A very long log: storage per step is capped (default 5,000 lines). Lines past the cap are not
  stored, the stored log records that it was truncated, and readers show a truncation line.
- Secrets in log text are redacted before storage, as they are before display today.
- A server restart mid-apply: the recovery path marks the step unknown as today; lines already
  stored keep their times.
- The hypervisor declares no task-log capability: nothing is captured and reads behave as today.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: While a step's task runs, the apply loop MUST read new log lines on each status poll
  and store them with the server's receive time.
- **FR-002**: After the task reports a final status, the apply loop MUST read the log once more,
  store any remaining lines, and mark the stored log complete before the step is recorded as
  finished.
- **FR-003**: A log read or store failure during the apply MUST NOT change the step's status, the
  plan's outcome or the apply's timing beyond the read itself.
- **FR-004**: Log text MUST be redacted before it is stored.
- **FR-005**: The stored log MUST be a record type of its own, with its own owning store under
  the record routing of ADR-0011 and its own required capabilities. It MUST NOT be copied into the
  plan record.
- **FR-006**: Reading a step's log MUST return the stored lines with their times when a stored log
  exists. When the stored log is not marked complete (the step ended unknown, the server
  restarted, or the cap was hit), the reader MUST continue past the stored lines with a live
  hypervisor read, without times, from the stored cursor. When no stored log exists, the reader
  MUST fall back to the live hypervisor read, without times.
- **FR-007**: Each task-log line event of the plan page's stream MUST carry `at`, the stored
  receive time as an ISO 8601 string, when the line has one.
- **FR-008**: The MCP tool `get_task_log` MUST return `at` on each line that has one.
- **FR-009**: The plan page MUST show the time column for live and replayed lines.
- **FR-010**: Per-step storage MUST stop at a cap (default 5,000 lines) and record that the log
  was truncated; readers MUST surface the truncation.
- **FR-011**: The hypervisor port's task-log contract MUST stay unchanged; receive time is added in
  the core, not by adapters.

### Key Entities

- **Task log (stored)**: one per plan step that started a task. Holds the plan id, the step index,
  the ordered lines (line number, redacted text, receive time), the read cursor for the
  hypervisor, a complete flag and a truncated flag.
- **Task log line (served)**: line number, text, optional receive time.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of lines captured during an apply are served with a time, live and after a
  reload.
- **SC-002**: Times shown after a reload match the times shown live, to the second.
- **SC-003**: A capture failure never changes a plan's outcome (covered by a test that fails every
  log read during an apply).
- **SC-004**: The time a line shows is at most one status-poll interval after the hypervisor
  wrote it.

## Assumptions

- The time recorded is the server's receive time, not the hypervisor's write time. It lags the
  write by at most one poll interval. The UI does not label the difference.
- The built-in PostgreSQL store's generic records table holds the new record type without a
  schema change; the plan confirms this and adds a migration only if the store needs one.
- Plans applied before this change keep their logs only in the hypervisor, read live without
  times.

## Amendment note (2026-12-09)

Spec 006 (`specs/006-task-log-live-times/`) closes two gaps in this spec's delivery. While a step
runs, reads now serve stored, timed lines only, so a live viewer never receives an untimed line.
The capture now reads every hypervisor page before it marks a log complete. The accepted text
above is unchanged.
