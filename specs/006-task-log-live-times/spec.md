# Feature Specification: Live task-log viewers see stored times; the drain reads every page

**Feature Branch**: `task-12-task-log-live-times`

**Created**: 2026-12-09

**Status**: Draft

**Input**: Backlog TASK-12, found at the close of the TASK-11 sweep and confirmed on `main` at
5039df3. Spec 005 (`specs/005-log-timestamps/`) captures task-log lines with receive times during
apply. Two gaps remain in `packages/core/src/app/gate.ts`:

1. While a step is still running, a reader that has consumed every stored line continues with a
   live hypervisor read, and a reader with no stored log yet falls back to one. The plan page's
   stream polls on its own timer, so a live viewer receives lines without times, and its cursor
   moves past them. Those lines are never re-served with their stored times.
2. The capture reads one hypervisor page per call. The Proxmox adapter returns at most 500 lines
   per page. A step that ends with more than one page unread is marked complete, and a complete
   stored log never asks the hypervisor again, so the remaining lines are hidden.

## Context

Spec 005's success criteria SC-001 and SC-002 promise that every captured line is served with a
time, live and after a reload. TASK-11's acceptance criterion 2 says the same for live lines.
Replays after an apply are already correct; this spec closes the live-viewer gap and the
multi-page gap. It changes no contract shape: the served page, the SSE events and the MCP result
keep the shapes spec 005 defined.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A live viewer sees every line with its time (Priority: P1)

The operator watches a plan apply. Every log line appears with its receive time, never without
one, and the same time shows after a reload.

**Why this priority**: it is the scenario TASK-11 was carded for.

**Independent Test**: read a running step's log repeatedly while the apply loop captures it, with
the reader polling faster than the capture. Every served line carries a time, and no line is
skipped or repeated.

**Acceptance Scenarios**:

1. **Given** a running step whose stored log lags the hypervisor, **When** a reader has consumed
   every stored line, **Then** the read returns no lines and the same cursor, and the hypervisor
   is not read for that step.
2. **Given** a running step with no stored log yet, **When** a reader reads, **Then** the read
   returns no lines, and the hypervisor is not read.
3. **Given** the capture stores more lines, **When** the reader reads again, **Then** it receives
   them with their times, continuing from its cursor.

---

### User Story 2 - A long log is captured to its end (Priority: P1)

A task writes more lines between two polls, or before its end, than one hypervisor page holds.
The stored log still holds every line up to the cap.

**Why this priority**: without it, the end of a long log, usually the error that explains a
failure, is hidden.

**Independent Test**: run a step whose task log grows by more than one page between polls, and
whose final log spans several pages. The stored log holds every line, in order, and is complete.

**Acceptance Scenarios**:

1. **Given** a poll where the hypervisor holds more than one unread page, **When** the capture
   runs, **Then** it reads pages until the hypervisor returns no new line.
2. **Given** a final task status, **When** the drain runs, **Then** it reads every remaining page
   before it marks the stored log complete.
3. **Given** the cap is reached partway through the pages, **When** the capture runs, **Then** it
   stops reading, marks the log truncated, and keeps the cursor after the last stored line.

---

### User Story 3 - Finished steps behave as today (Priority: P2)

Once a step has finished, reads behave as spec 005 defined: stored lines first, then live and
untimed past an incomplete or truncated log, or the live fallback when no stored log exists.

**Why this priority**: steps that end unknown, and plans applied before spec 005, must stay
readable.

**Independent Test**: the existing spec 005 read tests pass unchanged for finished steps.

**Acceptance Scenarios**:

1. **Given** a step that ended unknown with an incomplete stored log, **When** a reader passes the
   stored lines, **Then** it continues live without times, as today.
2. **Given** a finished step with no stored log, **When** a reader reads, **Then** it falls back to
   the live read without times, as today.

### Edge Cases

- A hypervisor without the task-log capability: nothing is captured, so the running-step rule does
  not apply, and reads behave as today.
- The SSE stream ends when the plan is final. Its last loop runs after the drain stored every line,
  so a live viewer receives the tail with times before the end event.
- A server restart mid-apply: recovery marks the step unknown, so reads continue live past the
  stored lines, as today.
- A page that returns lines but does not advance the cursor: the capture stops reading for that
  call, so a misbehaving adapter cannot loop forever.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: While a step's recorded status is `running` and the hypervisor declares the task-log
  capability, a read MUST serve stored lines only. It MUST NOT continue live, and MUST NOT fall
  back to a live read when no stored log exists.
- **FR-002**: Each capture call MUST read hypervisor pages until a page returns no line or does not
  advance the cursor, or until the cap is reached.
- **FR-003**: The drain after a final task status MUST complete FR-002's loop before it marks the
  stored log complete.
- **FR-004**: Reads of a finished step MUST behave as spec 005 FR-006 defines.
- **FR-005**: Capture failures MUST still never change a step's status or a plan's outcome (spec 005
  FR-003).
- **FR-006**: The served page, the SSE events and the MCP result MUST keep the shapes of spec 005.

### Key Entities

No new entity. The stored task log (spec 005 data model) is unchanged.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a test where the reader polls faster than the capture, 100% of lines served for a
  running step carry a time.
- **SC-002**: In a test with a final log of several pages, the stored log holds every line and is
  complete.
- **SC-003**: Every spec 005 test passes unchanged, or changes only where it asserted the running-
  step behaviour this spec replaces.

## Assumptions

- A live viewer sees a line at most one poll interval after the hypervisor wrote it, as spec 005
  SC-004 already allows.
- Adapters advance `nextLine` past every line they return, as both adapters do today.
