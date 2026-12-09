# Feature Specification: State-table families for node status, VM lock and agent-key status

**Feature Branch**: `task-10-state-families`

**Created**: 2026-12-09

**Status**: Draft — proposed families approved by the operator at OC-2 (2026-12-09), as proposed

**Input**: Backlog TASK-10, a follow-up from TASK-9 (PR #7). The Signal state table
(`apps/web/app/lib/states.ts`, 28 entries) has no family for three values the UI shows, so those
values still render as stock badges: node status online/offline/unknown (inventory), the VM
`locked: <lock>` tag (inventory and VM detail), and agent-key Active/Revoked (agent keys). T034 of
`specs/002-design-system` was ticked with this exception recorded.

## Context

Spec 002 makes the state table the single source of truth for every status the UI shows
(FR-011). A status pill reads its icon, label, hue and rung from the table, and the token check
(`scripts/check-tokens.mjs`) enforces the table's rules:

1. Every family uses at least two rungs.
2. No rung holds more than three states of one family.
3. States that share a rung in one family differ in icon.
4. Reserved hues: warn (amber) belongs to `destructive` only; danger (red) belongs to `failed`,
   `refused`, `invalid` and `unsupported` only.

The rung ladder reads: **pale** marks a passive state, **mid** a settled one, **solid** a state
that needs action or is in flight. The direction (Signal) is settled by
`docs/decisions/task-9-design-direction.md` and is not reopened here.

This spec adds three families and replaces the last three stock badges. The colour vocabulary is
a design decision, so the proposal below is operator checkpoint OC-2 of the sweep runbook
`docs/design/board-sweep-2026-12-09-runbook.md`. Implementation does not start until the
operator approves it or amends it.

## Proposed families (OC-2)

| Family | State | Label shown | Icon | Hue | Rung | Why |
|---|---|---|---|---|---|---|
| Node | `online` | online | `Circle:filled` | ok | mid | Same reading as VM `running`: up and settled. |
| Node | `offline` | offline | `CircleX:ring` | danger | pale | Unreachable is the meaning the pale-red pill already declares (`contrast-pairs.json`: "invalid / unreachable"). Needs `offline` added to the reserved danger list. |
| Node | `unknown` | unknown | `CircleHelp` | unknown | pale, dashed | Same treatment as every other `unknown` in the table. |
| VM lock | `locked` | the raw lock name, after `locked:` (for example `locked: backup`) | `Lock` (new Lucide icon) | violet | mid | A lock means another operation holds the VM; violet already means "held, not failed" (VM `paused`). |
| VM lock | `unlocked` | unlocked | `LockOpen` (new Lucide icon) | neutral | pale | Gives the family its second rung (rule 1). Shown on the VM detail page only, where the lock is a property; tables show nothing when no lock is held. |
| Agent key | `active` | active | `CircleCheck:ring` | ok | mid | Usable and settled. |
| Agent key | `revoked` | revoked | `Ban` | neutral | pale | Revoking is the operator's own finished act, like Plan `rejected`: passive, not a failure. The stock badge's red is dropped. |

The table grows from 28 entries in 7 families to 35 entries in 10 families.

**Alternatives the operator may pick instead:**

- Node `offline` as neutral pale with `Circle:ring` (the VM `stopped` reading). This needs no
  change to the reserved danger list, but an unreachable node then looks like a stopped one.
- Agent key `revoked` as danger. This needs `revoked` added to the reserved danger list and
  makes a routine, intended act read as a failure.
- VM lock `locked` as action solid (in flight). This puts an orange "needs action" pill on every
  backup run, where no operator action is needed.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Read node status at a glance (Priority: P1)

The operator scans the inventory and tells an online node from an offline or unknown one by
icon, label and lightness, in both themes and in greyscale.

**Why this priority**: an offline node hides every VM on it. It is the highest-impact state of
the three.

**Independent Test**: open the inventory with the demo data in each theme. Every node header
shows a status pill drawn from the Node family. Apply a greyscale filter: the three node states
still differ.

**Acceptance Scenarios**:

1. **Given** a node reported online, **When** the inventory renders, **Then** its header shows the
   Node `online` pill.
2. **Given** a node reported offline or unknown, **When** the inventory renders, **Then** its
   header shows the matching Node pill, and the unknown pill has a dashed outline.

---

### User Story 2 - See which VMs are locked and why (Priority: P1)

The operator sees that a VM is locked and by which operation, in the inventory row and on the VM
detail page, in the same pill vocabulary as every other state.

**Why this priority**: a locked VM refuses power and snapshot actions. The operator must see the
lock before trying one.

**Independent Test**: lock a VM in the fake hypervisor with `backup`. The inventory row and the
detail page show a VM lock pill labelled `locked: backup`.

**Acceptance Scenarios**:

1. **Given** a VM with lock `backup`, **When** the inventory renders, **Then** the row shows the VM
   lock `locked` pill with the label `locked: backup`.
2. **Given** a VM with a lock value the table has never seen (for example `snapshot-delete`),
   **When** the page renders, **Then** the same `locked` pill shows with that raw value, and no
   console warning fires.
3. **Given** a VM without a lock, **When** the VM detail page renders, **Then** it shows the
   `unlocked` pill; the inventory row shows no lock pill.

---

### User Story 3 - Tell active keys from revoked ones (Priority: P2)

The operator scans the agent-key list and tells active keys from revoked ones by icon, label and
lightness.

**Why this priority**: the list is short and the revoke button already marks active keys, so
the risk of misreading is lower.

**Independent Test**: create a key and revoke it in the demo stack. The list shows one `active`
pill and one `revoked` pill from the Agent key family.

**Acceptance Scenarios**:

1. **Given** an active key, **When** the agent-key page renders, **Then** the status cell shows
   the Agent key `active` pill.
2. **Given** a revoked key, **When** the page renders, **Then** the status cell shows the Agent key
   `revoked` pill.

---

### User Story 4 - The gallery shows the new families (Priority: P2)

The designer or operator opens `/design` and sees every family, including the three new ones, in
both themes and in the greyscale strip.

**Why this priority**: the gallery is how state-table changes are reviewed.

**Independent Test**: open `/design` in each theme. The state section lists 35 entries in 10
families; the greyscale strip includes the new pills.

**Acceptance Scenarios**:

1. **Given** the updated table, **When** the gallery renders, **Then** it shows all 35 entries,
   grouped by family, in light and dark.
2. **Given** the gallery's greyscale strip, **When** it renders, **Then** it includes each new state.

### Edge Cases

- A lock value is free text from the hypervisor. The pill shows it verbatim after `locked:`, and
  never treats it as a state key; the table stays closed.
- An empty-string lock counts as no lock, as today.
- A node status outside the three known values falls back to the badge's existing neutral
  fallback, with its development-mode warning, as for every family.
- The amber hue stays reserved for `destructive`; no new state uses it.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The state table MUST add the Node, VM lock and Agent key families with the states,
  labels, icons, hues and rungs approved at OC-2 (the table above until the operator amends it).
- **FR-002**: The token check MUST pass with the new entries, including rule 1 (two rungs per
  family), rule 3 (icon clash) and rule 4 (reserved hues). Any reserved-list change the approved
  proposal needs MUST land in `contrast-pairs.json` in the same change.
- **FR-003**: The status badge MUST accept an optional detail string that it renders after the
  table label, separated by `: `, so the VM lock pill shows the raw lock name without adding a
  state per lock value.
- **FR-004**: The inventory node header MUST render the Node family pill in place of the stock
  badge.
- **FR-005**: The inventory row and the VM detail header MUST render the VM lock `locked` pill
  with the raw lock name in place of the stock badge. The VM detail page MUST show the `unlocked`
  pill when no lock is held.
- **FR-006**: The agent-key status cell MUST render the Agent key family pill in place of the
  stock badges.
- **FR-007**: No file under `apps/web/app/routes/` MUST import the stock `Badge` component after
  this change.
- **FR-008**: Any new icon MUST come from Lucide and be added to the icon key type and the icon
  map, following spec 002 FR-019.
- **FR-009**: The `/design` gallery MUST show the new families in both themes and in the greyscale
  strip.
- **FR-010**: Every place that states the entry count MUST be updated to the new count: the
  gallery's own text, `e2e/gallery.spec.ts`, `docs/design/design-system/README.md`, the
  regenerated `docs/design/design-system/token-check-report.md`, and spec 002 by an amendment
  note (never a rewrite of its accepted text).
- **FR-011**: Unit tests MUST cover the new families' rendering, the lock detail label, and an
  unseen lock value rendering without a warning.

### Key Entities

- **State entry**: family, state key, label, icon, hue, rung, optional dashed flag (unchanged
  shape).
- **Node status**: `online | offline | unknown`, from the hypervisor port.
- **VM lock**: a free-text lock name or none, from the hypervisor port.
- **Agent key status**: derived from the key's revoked time: revoked when set, else active.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Zero stock badges remain in the app's route files.
- **SC-002**: The token check passes in both themes with 35 entries in 10 families.
- **SC-003**: Every new state is distinguishable from its siblings in greyscale by icon and label
  alone, in both themes, as checked in the gallery's greyscale strip.
- **SC-004**: The gallery end-to-end test passes in both colour schemes with the new count.

## Assumptions

- The hypervisor's node status and lock values keep their current shapes; no server or port
  change is needed.
- Lucide ships `Lock` and `LockOpen` in the version the app already depends on.
- Agent-key status stays derived from the revoked time; no new server field is needed.
