# Implementation Plan: Timestamps on live task-log lines

**Branch**: `task-11-log-timestamps` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/005-log-timestamps/spec.md`

## Summary

The apply loop in `packages/core/src/app/gate.ts` captures task-log lines on every status poll.
It stores them, redacted, with `clock()` receive times, in a new record type `task-log`: one
record per plan step. `gate.taskLog` serves stored lines with `at`. When the stored log is
incomplete or truncated, it continues live from the stored cursor without times. When no stored
log exists, it falls back to today's live read. The SSE `line` event and the MCP tool
`get_task_log` add `at`. The plan page already renders `at`, so its only change is the
truncation note. Decisions are in [research.md](research.md), shapes in
[data-model.md](data-model.md) and [contracts/](contracts/).

## Technical Context

**Language/Version**: TypeScript 5, Node 22 (ADR-0012)

**Primary Dependencies**: Hono (server, SSE), React Router 7 (web), MCP SDK (server)

**Storage**: record-store port (ADR-0011). The new type `task-log` lives in the built-in
PostgreSQL store and the in-memory store. Both use one generic table or map keyed by
`(type, id)`, so **no migration** is needed (checked against `0001_init.sql`).

**Testing**: vitest. Core gate tests use the fake hypervisor and an injected clock and sleep. The
record-store contract suite runs against both stores. Server tests use `apps/server/test/harness.ts`.
Playwright e2e is the orchestrator's job.

**Target Platform**: Linux container (server), browser (web)

**Project Type**: monorepo web service: core, adapters, server, web

**Performance Goals**: one extra hypervisor read per status poll while a task runs. A store write
happens only when new lines arrived. At most 5,000 lines are stored per step.

**Constraints**:

- The hypervisor port is unchanged (FR-011).
- A capture failure never changes an apply's outcome (FR-003).
- Text is redacted before storage (FR-004).

**Scale/Scope**: about 8 source files and their tests

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. Tests and fixtures use the fake hypervisor's
  canned lines. Log text is redacted before storage, as before display.
- **II. Ports and adapters**: PASS.
  - The hypervisor port contract is unchanged. Receive time is added in the core.
  - The record-store port gains one record type, `task-log`, with no new operation.
  - The contract suite gains a case that round-trips a `task-log` record through `put`, `get`
    and `compareAndSet`, so both store adapters prove they hold it.
  - Capture runs only when `capabilities().taskLog` is true, so the core degrades when an adapter
    lacks the capability.
- **III. Gate every write at the tool**: PASS. No new write action. Capture is a side effect of an
  approved apply. `get_task_log` stays a read, audited as today.
- **IV. Cite or abstain**: N/A.
- **V. Vertical slices, done in full**: PASS. Core, store contract, server SSE, MCP tool and web
  land in one PR.

**ADR verdicts:**

- **ADR-0005 (ports and adapters)**: compliant. No adapter learns about receive times, and no
  port changes shape.
- **ADR-0011 (record ownership)**: compliant, no superseding ADR needed.
  - Item 1 says infra-plane defines its record types. Slice 1 already added `session`,
    `agent-key` and `target-counter` beyond the ADR's examples, recorded in
    `specs/001-vm-lifecycle/contracts/record-store-port.md`. That is the precedent this follows.
  - `task-log` is its own type with its own routing entry (item 3). It is owned by the built-in
    store (item 4).
  - It declares its required capability: `conditionalWrite`. One writer appends by
    compare-and-set, and the stored version guards against a stale writer after a restart.
  - It is not stored inside the plan record, so the plan and the task log can be handed over
    independently (item 6).
  - [contracts/record-store-task-log.md](contracts/record-store-task-log.md) amends spec 001's
    record-type list for this slice.

Post-design re-check: PASS, unchanged.

## Design

### Record (`packages/core/src/domain/task-log.ts`, new)

See [data-model.md](data-model.md).

- `RecordType` in `ports/record-store.ts` gains `"task-log"`.
- The id is `urn:infra-plane:task-log:<plan-uuid>:<step-index>`. The plan uuid comes from
  `parseId(plan.id)`. The id follows the derived-id pattern of `target-counter`.
- The constant `TASK_LOG_MAX_LINES = 5000` is exported, and `GateOptions.taskLogMaxLines`
  overrides it for tests.

### Capture (gate `runStep`)

- Keep a local cursor `next` (starting at 0) and a local record handle.
- On each poll iteration, after `taskStatus`, call `captureLog(plan, step, task)`. The call
  happens only when `hypervisor.capabilities().taskLog` is true.
- `captureLog`:
  1. Calls `hypervisor.taskLog(task, { fromLine: next })`.
  2. Stamps every returned line with the same `clock().toISOString()`, the receive time of this
     poll.
  3. Redacts each line's text with `redactSecrets`.
  4. Appends lines up to the cap. When the cap is hit, it sets `truncated: true` and stores no
     further lines.
  5. Sets `cursor = page.nextLine` and writes the record. The first write uses `put`; later
     writes use `compareAndSet` with the held version.
  - The store write happens only when lines were added or a flag changed.
  - All of this runs inside `try/catch`. On any error, `captureLog` returns and leaves `next` at
    its last stored value, so the next poll retries from there (FR-003).
- When `taskStatus` reports final, run `captureLog` once more (the drain, FR-002). Then set
  `complete: true` in the same write, or in a flag-only write if no lines arrived. Only then
  call `setStep` with the final status.
- The deadline path (`unknown`) and the action-call failure path never set `complete`.
- Pages are read by **position**: `fromLine` and `cursor` are the hypervisor's `nextLine` values,
  passed back unchanged. The fake's `n` is 0-based and Proxmox's `n` is 1-based, so line numbers
  are stored as given and never used for paging.

### Read (gate `taskLog`)

Resolve the step as today, then:

1. Load the `task-log` record for `(plan, step)`.
2. **No record**: run today's live read. Lines carry `at: null`.
3. **Record exists**:
   - Serve stored lines by array position. `fromLine` is an index into `lines`, so the page is
     `lines.slice(fromLine)` and `nextLine = fromLine + returned`.
   - When the caller has consumed every stored line (`fromLine >= lines.length`) and the record
     is not `complete`, or is `truncated`, continue live. Call
     `hypervisor.taskLog(taskRef, { fromLine: record.cursor + (fromLine - lines.length) })`.
     Return those lines with `at: null` and
     `nextLine = lines.length + (page.nextLine - record.cursor)`.
   - The served cursor space is "stored lines first, then live lines past the stored cursor", so
     the SSE handler's existing cursor loop works unchanged.
   - When the record is `complete` and not `truncated`, never call the hypervisor.
4. The served page is `{ lines: ServedLine[], nextLine, truncated }`, where
   `ServedLine = { n, text, at: string | null }`. It is exported from core as `ServedTaskLogPage`.
   `Gate.taskLog`'s return type changes to it.

### Server

- `apps/server/src/api/plans.ts`, the SSE handler:
  - The `line` event data becomes `{ step, n, text, at }`.
  - `at` is omitted when null, so the existing `LogLine` type's optional `at` holds.
  - When a page reports `truncated: true` for the first time per step, emit one
    `event: truncated` with `{ step, after: <stored line count> }`.
- `apps/server/src/mcp/tools/plans.ts`, `get_task_log`:
  - Return `{ lines: [{ n, text, at }], nextLine, truncated }`.
  - Add to the description: lines captured during apply carry `at`, the server's receive time.

### Web

`apps/web/app/routes/plans.$id.tsx`:

- No change is needed for `at`. The parsed `LogLine` already carries it, and `LogStream` shows the
  column when any line has one.
- Listen for `truncated`, and under the log render one muted line: "Times stop after line N; later
  lines come straight from the hypervisor."

### Docs

Update any doc that states the `line` event shape or `get_task_log`'s result:

```
grep -rn "step, n, text\|get_task_log" docs specs/001-vm-lifecycle/contracts apps/server/src
```

Amend spec 001 contracts by a dated note, never by rewriting accepted text. FR-016 of spec 002 is
satisfied. Append a dated note to `specs/002-design-system/spec.md` saying so.

## Project Structure

### Documentation (this feature)

```text
specs/005-log-timestamps/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── record-store-task-log.md
│   └── task-log-read.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/ports/record-store.ts        # RecordType += "task-log"
packages/core/src/domain/task-log.ts           # new: TaskLogRecord, ids, cap
packages/core/src/app/gate.ts                  # capture in runStep; read in taskLog; GateOptions.taskLogMaxLines
packages/core/src/index.ts                     # exports
packages/core/test/contract/record-store.contract.ts   # task-log round-trip case
packages/core/test/gate-task-log.test.ts       # new
apps/server/src/api/plans.ts                   # SSE at + truncated event
apps/server/src/mcp/tools/plans.ts             # get_task_log at + truncated
apps/server/test/plans.test.ts                 # SSE carries at; replay keeps times
apps/web/app/routes/plans.$id.tsx              # truncated note
```

**Structure Decision**: existing packages; one new domain module and one new test file.

## Complexity Tracking

No violations.

## Implementation notes (2026-12-09)

- **Truncation cursor**: when the cap drops lines, `cursor = page.nextLine - dropped`. That is the
  hypervisor position after the last stored line, so readers continue live from it. Capture stops
  reading after truncation. This assumes `nextLine` advances by one per returned line, which holds
  for both adapters.
- **Extra field**: the record also carries `updatedAt` (ISO 8601), the time of its last write.
- **Server routing (T023)**: the record-type list was duplicated in `apps/server/src/index.ts` and
  `dev.ts`. It now lives once in `apps/server/src/record-types.ts`.
  `apps/server/test/record-types.test.ts` checks it against `checkRecordOwnership`, so a type
  missing from routing fails a test.
