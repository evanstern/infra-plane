# Feature Specification: Inbox

**Feature Branch**: `claude/project-thread-moenit` (task TASK-98)

**Created**: 2026-12-11

**Status**: Draft

**Input**: TASK-98, scoped by `docs/design/product/SPEC.md` §6 (layout, items, ranking, evidence
view, snooze and dismiss, Quiet panel), §5.3 (the Inbox count), §17 Q3 and Q4, and
`docs/design/design-system/additions-proposal.md` §1.2 (Check family), §2.2 and §4.3. ADR-0022
(capability registry, effect classes) governs the operations. Confirmed drawing:
`docs/design/product/confirmed/hybrid.html` (Inbox, wide and narrow).

## Context

The operator should land on one ranked list of what needs them, one item per decision. Today
what needs attention is spread across Plans (pending plans) and Backups (flags). This feature
builds the Inbox from those built facts, as a registry of item kinds that later slices add to,
with snooze and dismiss written as audited records of infra-plane's own.

## Decisions this spec makes

- **D1. Kinds are a registry in core.** An inbox kind declares: `id`, group, the pill (family and
  state), a `collect` function over the core services that returns that kind's items, the
  evidence rows of an item, its next action (and at most one secondary), and the report it links
  to. The Inbox service walks the registry. A slice adds a kind with one module and one line in
  the registry's list. The web side has a matching optional registry of **evidence bodies** keyed
  by kind id (for a chart, a diff, grouped events); a kind without one shows rows only. Neither
  the Inbox page nor the service changes when a kind is added.
- **D2. The first kinds** (SPEC §6.2), one item per decision:
  - `plan.pending`: Plan pending, Cannot wait, "Review and approve" → the plan page.
  - `backup.verification-failed`: Cannot wait, "Back up now" → the VM's Backups tab (the built
    backup action is there).
  - `backup.restore-failed`: Cannot wait, "Open the proof" → the subject's Backups tab.
  - `backup.no-backup`: This week, "Open the Backups tab" (no plan kind to add a backup job
    exists yet; SPEC's "open a plan to add it" waits for one).
  - `backup.behind`: overdue and size drop on one subject are one item (one action clears both:
    look at the Backups tab), This week; its pill is the subject's worst of the two.
  - `backup.unproven`: unproven and proof stale are one item, This week, "Record a restore proof"
    → the Backups tab's proof form.
  A subject with several flags of different kinds yields one item per kind, because each needs a
  different decision.
- **D3. Item identity.** An item's id is `<kind>:<subject>` (a plan id, a backup subject key).
  The **fact fingerprint** is a hash of the facts the item rests on (for backup kinds, the flags
  and the newest backup and proof ids; for a plan, its id and status). A dismissal stores the
  fingerprint; when the fingerprint changes, the item returns (SPEC §6.5).
- **D4. Snooze and dismiss are records.** A new record type `inbox-disposition` (id = item id,
  versioned, not append-only) holds `{ itemId, kind: "snooze" | "dismiss", reason, until?,
  fingerprint, actor, at }`. Undo deletes nothing: it writes the record back with
  `kind: "cleared"`. Every write (snooze, dismiss, undo) is an audit entry with the operator as
  actor, the item id and the reason. A Postgres migration adds nothing if records are stored
  generically; if the store needs a table change, add migration 0003.
- **D5. Operations.** Registered per ADR-0022: `inbox_list` (read), `inbox_item` (read: one item
  with its evidence and rank reason), `inbox_snooze`, `inbox_dismiss`, `inbox_undo` (record).
  The API exposes them at `GET /api/inbox`, `GET /api/inbox/:item`, `POST
  /api/inbox/:item/snooze|dismiss|undo`; the MCP surface lists them as the registry does for any
  operation (whatever TASK-90's tool sets expose by default).
- **D6. Ranking (SPEC §6.3).** Group from the kind; within a group, oldest "since" first. Each
  item carries `rankReason`, one sentence ("Cannot wait: a plan is waiting for approval and
  expires at 14:20."). **Q3 (operator, 2026-12-11): no escalation**; an item's group is fixed by
  its kind. Deadlines show in the item's since line.
- **D7. Pills (Q4, operator, 2026-12-11: keep the built pills).** The built Backup flag rungs
  stand; rank is carried by the group heading.
- **D8. The Check family** is added here (additions §1.2): `up` (Circle:filled, ok, mid),
  `down` (CircleX:filled, danger, solid), `flapping` (Activity, action, solid), `silent`
  (BellOff, stale, pale). The Sources-reporting list uses `up` and `silent` (a source unreachable
  on its last read is `down`).
- **D9. Quiet panel (SPEC §6.6)**, from what is built:
  - Quiet lines: backup subjects whose newest backup is verified and that are in no item
    ("8 of 11 backup subjects: newest backup verified") → the Backups report; plans: "No plan
    waiting" when none → Plans.
  - Sources reporting: the hypervisor (inventory) and each backup source, with a Check pill and
    the age of its last successful read (`lastReadAt`); unreachable is `down` with its reason;
    never read is `silent` ("no report yet"). The heading repeats "N of M sources reporting".
  - One sentence states the ranking rule.
- **D10. Landing.** `sections.ts` marks Inbox available, so `/` lands on `/inbox` and the top bar
  shows "Inbox N" (count of items not snoozed or dismissed; accessible name "Inbox, N items need
  you").
- **D11. "Ask about this"** on the evidence view opens the assistant panel (TASK-99) with the
  item's view described as "Inbox · <item title>" through the panel's view registry. No item
  context is sent to the model yet (TASK-94).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Land on what needs me (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a pending plan and backup subjects with flags, **When** the operator opens `/`,
   **Then** they land on `/inbox`; the heading says how many items need them; items sit under
   Cannot wait, This week and When you can (headings with counts as text; empty groups hidden),
   oldest first within a group.
2. **Given** a subject flagged overdue and size drop, **Then** it is one `backup.behind` item.
3. **Given** a subject flagged verification failed and unproven, **Then** it gives two items,
   one in Cannot wait and one in This week.
4. **Given** the top bar, **Then** it shows "Inbox N" first and the count excludes snoozed and
   dismissed items.

### User Story 2 - See the evidence and act (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an item selected on a wide screen, **Then** the right side shows its title, pill,
   entity link and since; the next action as the primary button; evidence rows each with a
   source in mono and an age (a fact past its limit carries the stale marker); the rank reason;
   links to the entity tab and the report; Snooze, Dismiss and Ask about this.
2. **Given** a narrow screen, **Then** selecting an item opens `/inbox/:item` as its own page
   with a way back.
3. **Given** a plan item, **Then** "Review and approve" opens the plan page; the Inbox never
   approves.

### User Story 3 - Snooze and dismiss with a reason (Priority: P1)

**Acceptance Scenarios**:

1. **Given** Snooze, **Then** a reason and an end time are required; confirming hides the item
   until then and writes an audit entry with the operator, item and reason.
2. **Given** Dismiss, **Then** a reason is required; the item hides until its facts change.
3. **Given** the foot line "2 snoozed · 1 dismissed this week · Show", **When** Show is chosen,
   **Then** those items list with their end time or reason and an Undo, which restores the item
   and writes an audit entry.
4. **Given** a snooze whose end time has passed, **Then** the item is back in its group.
5. **Given** a dismissed backup item whose subject gets a new backup or proof, **Then** it
   returns.

### User Story 4 - Quiet is accounted for (Priority: P2)

**Acceptance Scenarios**:

1. **Given** nothing selected, **Then** the Quiet panel shows the quiet lines with counts and
   links, the sources with Check pills and last-report ages, the "N of M sources reporting" line
   and the ranking sentence.
2. **Given** a backup source unreachable, **Then** it shows `down` with its reason.

### User Story 5 - A kind is added by registering it (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a test kind registered in a test, **Then** its items appear in the list and the
   evidence view without any change to the Inbox page or service.

### Edge Cases

- No items: the list says "Nothing needs you" and the Quiet panel shows.
- A source unreachable: its items come from the last good state with the stale marker on their
  evidence rows; the Inbox never empties silently.
- The selected item disappears (resolved elsewhere): the evidence view says it is resolved and
  offers the list.
- An item snoozed through the assistant later (TASK-93) carries "via assistant"; not built here.

## Requirements _(mandatory)_

- **FR-001**: Core MUST hold an inbox kind registry and an Inbox service that collects, ranks,
  filters by dispositions, and explains rank (D1, D2, D6).
- **FR-002**: Snooze, dismiss and undo MUST be stored as `inbox-disposition` records and audited
  (D4); a dismissal lapses when the fingerprint changes (D3).
- **FR-003**: The operations of D5 MUST be registered with their effect classes and served by the
  API with contract schemas in `packages/contracts`.
- **FR-004**: The web MUST serve `/inbox` and `/inbox/:item` per SPEC §6.1 and §6.4, with an
  evidence-body registry (D1).
- **FR-005**: The Check family MUST be added to the state table and pass the token check (D8).
- **FR-006**: The Quiet panel MUST follow D9.
- **FR-007**: `/` MUST land on `/inbox` and the top bar MUST show the Inbox count (D10).
- **FR-008**: Both stores (memory, Postgres) MUST support the new record type.

## Success Criteria _(mandatory)_

- **SC-001**: Each card acceptance criterion is covered by a test (unit, API or e2e).
- **SC-002**: Every snooze, dismiss and undo leaves exactly one audit entry.
- **SC-003**: Adding a kind touches no Inbox page or service file (shown by the test kind).
- **SC-004**: `pnpm check` passes apart from the known no-Docker baseline; CI green including
  store-postgres.

## Assumptions

- Plans' expiry time is on the plan record and is the "since" deadline word for plan items
  ("expires 14:20"); "since" is the plan's creation time.
- Backup flags, subjects and source states come from the built BackupService.
- Q3 and Q4 were answered by the operator by decision card on 2026-12-11 (D6, D7).
