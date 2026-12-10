# Feature Specification: Retrieval budget — live state is never dropped silently, carried chunks are not re-added

**Feature Branch**: `task-24-retrieval-budget`

**Created**: 2026-12-10

**Status**: Draft

**Input**: TASK-24. Findings F14 and F26c of the TASK-13 refactor triage
(`docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md`), drift from spec 007
FR-013. Runbook `docs/design/qa-debt-sweep-2026-12-10-runbook.md`, Lane 4. Spec number 021: the
runbook planned 020, which TASK-28 took.

**Operator decision OC-3 (2026-12-10)**: reserve up to 4 of the 16 chunk slots for live-state
chunks, and record on the answer record any item the budget still skips.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Live state reaches the model even when documents rank higher (Priority: P1)

`allocateHandles` takes new chunks in rank order and discards `skipped`, so a low-ranked live
chunk can be dropped without trace (F14).

**Independent Test**: call `allocateHandles` with more ranked chunks than the budget, live
chunks last.

**Acceptance Scenarios**:

1. **Given** 20 new chunks ranked documents first and 3 live chunks last, and no carried chunks,
   **Then** all 3 live chunks get handles and 13 documents get the rest.
2. **Given** 6 live chunks and 20 documents ranked live last, **Then** 4 live chunks get handles
   (the reservation), the documents fill the other 12 slots in rank order, and 2 live chunks are
   skipped.
3. **Given** live chunks that rank inside the budget anyway, **Then** the result equals today's
   rank-order allocation.
4. **Given** carried chunks that leave less room than 4, **Then** live chunks take all the room
   there is, in rank order.
5. **Given** the handles added, **Then** they are numbered in the input rank order, as today.

### User Story 2 - A skipped item is recorded on the answer (Priority: P1)

**Acceptance Scenarios**:

1. **Given** chunks the budget skips, **Then** the answer record's new `budgetSkipped` field
   lists each one as `{ source, itemId, kind }`, one entry per item (not per chunk), in rank order.
   An item with some chunks added and some skipped is listed too: the entry means "at least one
   chunk of this item was skipped".
2. **Given** nothing skipped, **Then** `budgetSkipped` is `[]`.
3. **Given** a record written before this field existed, **Then** it reads as `[]` (schema
   default; records are parsed on read since spec 018).

### User Story 3 - A carried chunk keeps its handle and is not re-added (Priority: P2)

A chunk cited in an earlier turn can come back from this turn's query and get a second handle
(F26c).

**Acceptance Scenarios**:

1. **Given** a carried chunk kept in the prompt and a new document chunk with the same `source`,
   `itemId`, `ref.version` and text, **Then** the new chunk is not added, and the carried chunk
   keeps its handle.
2. **Given** a carried chunk dropped by the carry cap (12) and the same chunk returned again,
   **Then** the new chunk is allocated as usual: dedupe runs against kept carried chunks only, so
   no chunk is lost.
3. **Given** a live chunk equal to a carried one, **Then** it is not deduplicated: a re-read live
   chunk carries a new as-of time.
4. **Given** a new chunk from the same item with different text, **Then** it is added as today.
5. **Given** a duplicate removed, **Then** it uses no budget slot.

### User Story 4 - The live-wins rule is tested (Priority: P2)

"Live state wins" exists only as prompt text and is untested (F14).

**Acceptance Scenarios**:

1. **Given** a document chunk and a live chunk that disagree (for example a VM's memory size),
   and 16 or more document chunks ranked above the live chunk, **When** a turn runs, **Then** the
   model's prompt holds both disagreeing chunks with their `live` and `document` labels and the
   rule that a live source wins. Under budget pressure this fails before the reservation.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `allocateHandles` MUST reserve up to `LIVE_RESERVE = 4` of the room left after
  carried chunks for new chunks whose `kind` is `live`, then fill the rest in rank order.
- **FR-002**: `added` MUST stay in input rank order; `skipped` MUST hold every new chunk not added.
- **FR-003**: The answer record MUST gain `budgetSkipped: { source, itemId, kind }[]`, default
  `[]`, filled from `alloc.skipped` with one entry per item. `ANSWER_SCHEMA_VERSION` stays 1.
- **FR-004**: New document chunks equal to a carried chunk the allocation keeps (same `source`,
  `itemId`, `ref.version` and text) MUST be removed. Live chunks are never deduplicated.
- **FR-005**: A test MUST show a disagreeing document and live chunk both reach the prompt with
  their labels and the live-wins rule.
- **FR-006**: Spec 007 gets dated notes on FR-013 (the reservation) and in the data model
  (`budgetSkipped`).

## Success Criteria *(mandatory)*

- **SC-001**: Unit tests on `allocateHandles` cover US1 scenarios 1 to 5.
- **SC-002**: A `qa` test shows `budgetSkipped` on a stored record, and `[]` on an old one.
- **SC-003**: A `qa` test shows a re-retrieved carried chunk keeps one handle.
- **SC-004**: The live-wins prompt test passes.
- **SC-005**: `pnpm check` passes; e2e light and dark pass.

## Assumptions

- `QueryChunk` carries `kind`, `source`, `itemId` and `text` (it does today).
- The review view and the web do not show `budgetSkipped` yet; the record is the trace.
