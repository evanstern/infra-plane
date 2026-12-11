# Feature Specification: Unified change timeline

**Feature Branch**: `claude/project-thread-ke5s57` (runbook OC-1: one push branch per lane)

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Backlog TASK-69, the unified change timeline. One timeline answers
'what changed before it broke?'. It lives at /timeline, and as the Changes tab of every entity (the
same list, filtered). Rows the assistant caused carry the operator's tag with 'via assistant'. Each
feature slice adds its own event kinds; the first build ships the kinds that exist."

## Context

Sources, in order of authority: the decision record `docs/decisions/task-96-product-ia.md`;
accepted ADRs (above all ADR-0007, ADR-0009, ADR-0011, ADR-0021); `docs/design/product/SPEC.md`
§9.1, §11.15, §14.4 and §5.7; `docs/design/design-system/additions-proposal.md` §4.7; the wave-1
runbook `docs/design/product-build-sweep-2026-12-11-runbook.md`.

The problem it solves: when something breaks, the operator's first question is what changed just
before it. Today the answer is spread over the Plans list, the Audit page (which also holds every
read and every refusal), and the Backups report. The timeline puts every change on one list, newest
first, with who or what made it.

The open question on the card, "which event sources ship first", is settled here: **the kinds
that exist today** (SPEC §9.1). Commits, merges, deploys, container restarts, alerts and board
changes do not exist in the product yet; each arrives with the slice that builds its source
(TASK-45 container actions, TASK-59 deploys, TASK-68 alerts, and so on), as one more event kind.

Terms:

- **Event**: one thing that changed, with a time, an actor, a kind, a one-line summary, the entity
  it touched, and a link to the record that proves it.
- **Event kind**: a stable name for a class of event (for example `plan.approved`).
- **Event source**: a place the timeline reads events from. The timeline never copies a record
  into a store of its own; it reads each source in place (ADR-0007, ADR-0011: one source of
  truth per record).
- **Entity**: the thing an event touched, named by a stable key: `vm:<vmid>`, `node:<name>`,
  `service:<name>`, or none (for example an agent key event).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - See what changed, newest first (Priority: P1)

The operator opens the Timeline and sees one list, newest first, of what changed in the estate and
who changed it: plans proposed, approved and rejected; changes applied, with their outcome; backup
runs; restore proofs recorded; agent keys created and revoked. Each row shows the time, the actor,
a kind icon, a one-line summary, the entity, and a link to the record behind it. Scrolling to the
end loads older events.

**Why this priority**: This is the view the card exists for, and it is useful with no write risk.

**Independent Test**: With the demo stack, propose, approve and apply a plan on a VM, record a
restore proof, and let the fake backup source report a run. Open the Timeline: each appears once,
in time order, with the right actor and a working link.

**Acceptance Scenarios**:

1. **Given** a plan was proposed, approved and applied, **When** the operator opens the Timeline,
   **Then** three rows appear for it, newest first, each naming the VM and linking to the plan.
2. **Given** an apply failed, **When** the operator opens the Timeline, **Then** its row says it
   failed and carries the failed state, not the succeeded one.
3. **Given** more events exist than one page holds, **When** the operator reaches the end of the
   list, **Then** the next older page loads with no event repeated or skipped.
4. **Given** a read, a sign-in or a refused call happened, **When** the operator opens the
   Timeline, **Then** none of them appears (they stay on the Audit page).

---

### User Story 2 - Narrow the list (Priority: P1)

The operator narrows the list by time window, entity, kind and actor. The filters are part of the
address, so a filtered timeline can be linked to, and the browser's Back returns to the filter set
before. When any filter is set, a "Clear" control resets them.

**Why this priority**: "What changed on this VM in the last hour" is the question the timeline
answers; without filters the list is too long to answer it.

**Independent Test**: With events on two VMs from two actors, set each filter in turn and check
that only the matching rows remain and that the address carries the filter.

**Acceptance Scenarios**:

1. **Given** events on `vm:101` and `vm:102`, **When** the operator filters to `vm:101`, **Then**
   only its rows remain.
2. **Given** the window "last 24 hours", **When** the operator applies it, **Then** no row older
   than 24 hours appears, and older pages are not offered.
3. **Given** an unknown kind or a malformed entity in the address, **When** the page loads,
   **Then** the operator sees a clear message naming the bad filter, not an empty list.

---

### User Story 3 - An entity's Changes tab (Priority: P2)

Every entity page that the shell's entity frame (TASK-97) provides gains a **Changes** tab: the
same list filtered to that entity, with the same row and paging. Today that is the VM page and the
node page; later entities (stack, service, share) get it when their pages land, with no further
work in this card.

**Why this priority**: It needs the entity frame from TASK-97, so it ships after the list, the
filters and the API.

**Independent Test**: Apply a plan on a VM, open the VM page's Changes tab, and see its rows and
none of another VM's.

**Acceptance Scenarios**:

1. **Given** the VM page, **When** the operator opens its Changes tab, **Then** the address
   carries the tab, and the list shows only that VM's events.
2. **Given** an entity with no events, **When** its Changes tab opens, **Then** an empty state says
   nothing has changed in the selected window and offers a wider window.

---

### User Story 4 - Agents and the assistant read the timeline (Priority: P2)

An agent (through the MCP server) and the assistant (through its read tools, once TASK-90/91 land)
can read the same timeline with the same filters, and get the same rows the page shows. When an
audit entry records that the assistant acted for the operator, the row shows the operator's tag
followed by "via assistant" (SPEC §11.15).

**Why this priority**: The question "what changed before the disk alert?" is one the assistant is
expected to answer (SPEC §11.6, the Timeline profile).

**Independent Test**: Call the timeline tool with an agent key and a VM filter, and compare the
result with the page for the same filter.

**Acceptance Scenarios**:

1. **Given** an agent key, **When** the agent reads the timeline, **Then** it receives the same
   events as the page for the same filters, and the read is audited.
2. **Given** an audit entry that carries `via: assistant`, **When** its event is shown, **Then**
   the row shows the operator's actor tag and "via assistant" in muted text.

### Edge Cases

- A source is unreachable (for example the backup source times out): the list still shows the
  other sources' events, and a notice names the source that could not be read. The page is never
  blank because one source failed.
- Two events with the same time: their order is stable across pages (ties break on event id).
- An event whose entity no longer exists (a destroyed VM): the row stays, with the entity key in
  mono and no link to a page that is gone.
- A backup run that is still in progress: shown once as running; its final outcome replaces it on
  a later load (the row's identity is the backup, not its state).
- The audit chain is broken: the timeline still lists entries; integrity is the Audit page's job.
- Secret values never appear: summaries come from redacted audit arguments only.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The system MUST present one list of change events from every source this build
  ships, newest first, with stable ordering for equal times.
- **FR-002**: The first build MUST ship these kinds and no others: `plan.proposed`,
  `plan.approved`, `plan.rejected`, `change.applied` (with outcome ok, failed or unknown),
  `backup.run` (with outcome ok, failed or running), `restore-proof.recorded`,
  `agent-key.created`, `agent-key.revoked`.
- **FR-003**: Reads, sign-ins and sign-outs, refused calls and internal recovery entries MUST NOT
  appear as events.
- **FR-004**: Each event MUST carry: id, time, kind, actor, an optional `via` (`assistant`), a
  one-line summary, an optional entity key, an optional outcome (`ok`, `failed`, `running`, `unknown`), a
  link to its record, and the name of its source.
- **FR-005**: The system MUST NOT store events as records of their own; each source is read in
  place (ADR-0011). An event's id MUST be derived from its source record's id, so the same event
  has the same id on every read.
- **FR-006**: The list MUST be filterable by time window (from, to), entity key, one or more
  kinds, and actor; filters combine with AND.
- **FR-007**: The list MUST page with an opaque cursor; walking all pages MUST yield every
  matching event exactly once while the underlying sources are unchanged.
- **FR-008**: When a source cannot be read, the result MUST still carry the other sources' events,
  and MUST name each unreadable source.
- **FR-009**: Invalid filters MUST be refused with a shared error code from the contracts error
  registry (ADR-0021), not answered with an empty list.
- **FR-010**: The web product MUST serve the timeline at `/timeline`, with filters in the address.
- **FR-011**: Each entity page in the shell's entity frame MUST offer a Changes tab, addressed as
  part of the URL, showing the timeline filtered to that entity.
- **FR-012**: The timeline row MUST follow additions-proposal §4.7: time in mono with tabular
  numerals; the actor tag, followed by "via assistant" in muted text when present; a kind icon; a
  one-line summary; the entity in mono; a link. It MUST be usable by keyboard and screen reader.
- **FR-013**: The same list MUST be readable over the HTTP API and as an MCP read tool, both
  audited as reads, with the same filters and the same event shape.
- **FR-014**: Adding a kind in a later slice MUST need only a new event source (or a new mapping
  in an existing one) and its kind name; nothing in the list, the API or the page changes.
- **FR-015**: Any actor that may read the Audit page MAY read the timeline; anonymous callers MUST
  be refused as they are for every other read.

### Key Entities

- **Timeline event**: id, at, kind, actor, via, summary, entity key, outcome, link, source.
- **Event source**: a named reader that, given filters, a page cursor and a limit, returns its
  events newest first. This build ships two: the audit log (plans, applies, restore proofs, agent
  keys) and the backup sources (backup runs).
- **Timeline page**: a list of events, a cursor for the next older page (or none), and the names
  of sources that could not be read.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: For the demo stack's scripted scenario, every change the operator made appears on
  the Timeline exactly once, with the right actor, entity and outcome.
- **SC-002**: The operator can answer "what changed on this VM in the last hour" in two actions
  from the Timeline (filter by entity, set the window), or one from the VM page (Changes tab).
- **SC-003**: The first page of the Timeline shows within 2 seconds on the demo stack with 1,000
  events across sources.
- **SC-004**: With one source unreachable, the list still shows every event from the other sources
  and names the missing one, in 100% of test runs.
- **SC-005**: The page and the agent tool return identical events for the same filters.

## Assumptions

- The audit log already records every change made through the product (ADR-0009) with its actor
  and target, so it is the source for plan, apply, proof and key events. No new audit writes are
  needed for this build.
- `via: assistant` is written on audit entries by the assistant's tool loop (TASK-91). Until then
  no entry carries it, and no row shows it; this card builds the field and its display.
- The backup sources' existing read (backup proof, TASK-39) is the source of backup runs; it is
  read through the backup service, not the raw adapters, so its deadline and errors apply.
- Hypervisor task outcomes reach the timeline through `apply_change.outcome` audit entries; the
  hypervisor's own task list is not read in this build.
- The incident group row (additions §4.7) arrives with TASK-70; this build ships only plain rows.
- The timeline display block for chat is phase 3 of display blocks; this card defines the event
  shape it will render, not the block.
- The Timeline top-bar link is part of the shell (TASK-97, SPEC §5.3). This card adds the link
  to the shell's link list only if the shell leaves it out because the page was not yet built.
