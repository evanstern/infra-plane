# Implementation Plan: Live task-log viewers see stored times; the drain reads every page

**Branch**: `task-12-task-log-live-times` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/006-task-log-live-times/spec.md`

## Summary

Two changes in `packages/core/src/app/gate.ts`. In `gate.taskLog`, a step whose recorded status is
`running` serves stored lines only, when the hypervisor declares the task-log capability. In
`makeCapture`, each call reads pages in a loop until the hypervisor has no new line, or the cap is
reached. No contract, record or route changes.

## Technical Context

**Language/Version**: TypeScript 5, Node 22 (ADR-0012)

**Primary Dependencies**: none new

**Storage**: the `task-log` record of spec 005, unchanged

**Testing**: vitest, `packages/core/test/gate-task-log.test.ts` (fake or stub hypervisor, injected
clock and sleep); e2e by the orchestrator

**Target Platform**: Linux container (server)

**Project Type**: monorepo web service; change confined to core

**Constraints**: capture never changes an outcome (spec 005 FR-003); contract shapes unchanged

**Scale/Scope**: one source file, one test file

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. Tests use stub log lines.
- **II. Ports and adapters**: PASS. No port changes. The running-step rule applies only when
  `capabilities().taskLog` is true, so the core still degrades without the capability.
- **III. Gate every write at the tool**: N/A. No new write.
- **IV. Cite or abstain**: N/A.
- **V. Vertical slices, done in full**: PASS. A fix to slice 005's behaviour, with tests, in one PR.
- **ADR-0005 and ADR-0011**: unchanged and compliant. No record type, store or port changes.

Post-design re-check: PASS, unchanged.

## Design

### Read: running steps serve stored lines only (FR-001)

In `gate.taskLog`, after resolving `step` and loading the record:

- Let `capturing = step.status === "running" && hypervisor.capabilities().taskLog`.
- When `capturing` and no record exists, return `{ lines: [], nextLine: fromLine, truncated: false }`.
- When `capturing` and a record exists, return `lines.slice(fromLine)` with their `at`,
  `nextLine = fromLine + returned`, `truncated: rec.truncated`. Never call the hypervisor.
- Otherwise keep the spec 005 behaviour unchanged.

Order holds: the apply loop runs the drain, then marks the record complete, then sets the step's
final status. A reader that sees a final status therefore sees the complete record.

### Capture: read pages until done (FR-002, FR-003)

In `makeCapture`, replace the single `hypervisor.taskLog` call with a loop:

1. Read a page from the current position.
2. Stamp every line of the call with one receive time (one `clock()` read per capture call, as
   today).
3. Append lines up to the cap, and advance the position to `page.nextLine` (minus dropped lines on
   truncation, as today).
4. Stop when the page has no line, when `page.nextLine` does not advance, when the cap is reached,
   or after 100 pages in one call, as a safety bound.

The write happens once per call, after the loop, only on change, as today. Errors inside the loop
end the call; lines already read in the call are not stored, and the next call retries from the
last stored position.

## Project Structure

### Documentation (this feature)

```text
specs/006-task-log-live-times/
├── spec.md
├── plan.md
├── quickstart.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/app/gate.ts             # taskLog running rule; makeCapture page loop
packages/core/test/gate-task-log.test.ts  # new and adjusted cases
```

**Structure Decision**: core-only change.

## Complexity Tracking

No violations.
