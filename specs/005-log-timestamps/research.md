# Research: Timestamps on live task-log lines

## R1. Which time a line carries (OC-1)

- **Decision**: the server's receive time, captured during apply (operator, 2026-12-09, option a).
- **Rationale**: the hypervisor's task log has no per-line time. Proxmox rows are `{n, t}`, where
  `t` is the text. Capturing during apply is the only option whose times survive a reload and
  don't depend on someone watching.
- **Alternatives considered**: stamp on first read (the time would be the viewer's, not the
  task's); accept the gap and amend FR-016 of spec 002.

## R2. Where the captured lines live

- **Decision**: a new record type `task-log`, one record per plan step, owned by the built-in store.
- **Rationale**: ADR-0011 item 3 gives each type its own owner and lets types be handed over
  independently. Putting lines inside the plan record would tie a large, chatty log to the
  transactional plan, and would bloat every `get_plan` read, including the MCP results agents
  read. Slice 1 added `session`, `agent-key` and `target-counter` the same way, so no
  superseding ADR is needed.
- **Alternatives considered**:
  - Embed in `PlanStep`: one store, but it bloats plan reads and couples the two types for
    handover.
  - Immutable per-poll chunk records: no rewrites, but a read needs a filtered, ordered query
    across chunks plus cursor stitching.

## R3. One growing record or per-poll chunks

- **Decision**: one growing record per step, rewritten by compare-and-set when new lines arrive.
  Capped at 5,000 lines.
- **Rationale**: the simplest read (one `get`). Writes happen only on polls that bring lines.
  Typical power and snapshot tasks write tens of lines. The cap bounds the worst case at roughly
  5,000 × 100 bytes.
- **Alternatives considered**: chunks (see R2). Revisit if long-running task types such as
  backups are added later.

## R4. Paging

- **Decision**: page by position. The capture loop passes the hypervisor's `nextLine` back
  unchanged and stores it as `cursor`. Readers index the stored `lines` array by position.
- **Rationale**: the fake hypervisor numbers lines from 0 and Proxmox from 1. Line numbers are
  kept as given for display only.

## R5. Clock

- **Decision**: the gate's injected `clock()`, the same clock as `startedAt` and `endedAt`.
- **Rationale**: tests control it, and times stay consistent with step times on the same plan.

## R6. Incomplete logs

- **Decision**: the drain after a final status sets `complete`. A reader continues live, without
  times, past the stored cursor whenever the record is not `complete` or is `truncated`.
- **Rationale**: a step that ends `unknown` (deadline or restart) may still be writing on the
  hypervisor. A truncated log has lines past the cap. Neither may hide lines.

## R7. Migration

- **Decision**: none.
- **Rationale**: `0001_init.sql` stores every type in one generic `records` table keyed by
  `(type, id)`, with no per-type constraint except the audit append-only trigger. The in-memory
  store keys by type the same way.
