# Implementation Plan: State-table families for node status, VM lock and agent-key status

**Branch**: `task-10-state-families` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/004-state-families/spec.md`

## Summary

Add three families to the Signal state table: Node (online, offline, unknown), VM lock (locked,
unlocked) and Agent key (active, revoked). Values are fixed by operator checkpoint OC-2. Give
`StatusBadge` an optional `detail` prop so the VM lock pill can show the raw lock name. Replace the
last stock `Badge` uses in the routes, then update every place that states the entry count.

## OC-2 decision (operator, 2026-12-09)

Approved as proposed in spec.md, all three items:

- Node `offline` is pale red (`danger`, `pale`, `CircleX:ring`). `offline` joins the reserved
  danger states in `contrast-pairs.json`.
- VM lock keeps the proposed shape. `locked` is violet mid with the `Lock` icon and a raw-name
  detail. `unlocked` is neutral pale with `LockOpen`, shown on the VM detail page only.
- Agent key `active` is ok mid with `CircleCheck:ring`. `revoked` is neutral pale with `Ban`.

## Technical Context

**Language/Version**: TypeScript 5 (React Router 7 web app, ADR-0012)

**Primary Dependencies**: React 19, shadcn/ui, `lucide-react` 1.89.0 (exports `Lock` and `LockOpen`,
checked 2026-12-09)

**Storage**: N/A

**Testing**: vitest + Testing Library (`apps/web/test/`); `scripts/check-tokens.mjs` (inside
`pnpm check`); Playwright `e2e/gallery.spec.ts` (orchestrator only)

**Target Platform**: browser, light and dark themes

**Project Type**: web application (`apps/web`)

**Constraints**: the token check's four state-table rules and its amber-file allowlist; no new
amber use

**Scale/Scope**: 7 new entries (28 → 35), 3 new families (7 → 10), 4 route files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. Gallery and tests use fixture data and
  placeholder lock names (`backup`, `snapshot-delete`).
- **II. Ports and adapters**: PASS. No port or adapter change. The web app reads node status and
  lock from the existing API shapes.
- **III. Gate every write at the tool**: N/A. Display only.
- **IV. Cite or abstain**: N/A.
- **V. Vertical slices, done in full**: PASS. Table, component, routes, gallery, docs and tests land
  together.
- **Decision records**: no ADR touched. Spec 002 is amended by a dated note, not rewritten. Spec 002
  is a spec, not an ADR.

Post-design re-check: PASS, unchanged.

## Design

### State table (`apps/web/app/lib/states.ts`)

- Extend `Family` with `"Node" | "VM lock" | "Agent key"`.
- Extend `IconKey` with `"Lock" | "LockOpen"`.
- Append the entries in this order, after the `Marker` family:

| Family | State | Icon | Hue | Rung | Extra |
|---|---|---|---|---|---|
| Node | online | `Circle:filled` | ok | mid | |
| Node | offline | `CircleX:ring` | danger | pale | |
| Node | unknown | `CircleHelp` | unknown | pale | dashed |
| VM lock | locked | `Lock` | violet | mid | |
| VM lock | unlocked | `LockOpen` | neutral | pale | |
| Agent key | active | `CircleCheck:ring` | ok | mid | |
| Agent key | revoked | `Ban` | neutral | pale | |

Rule check by hand:

- Rule 1: every family uses two rungs.
- Rule 2: no rung holds more than two states of one family.
- Rule 3: the Node pale rung holds `CircleX:ring` and `CircleHelp`, which differ.
- Rule 4: `offline` uses danger, so it must be added to `reservedHues.danger.states`.
- Every pill pair the new entries use already exists: `pill-ok-mid`, `pill-dangerpale`,
  `pill-neutral`, `pill-violet-mid`.

### Reserved hues (`apps/web/app/styles/contrast-pairs.json`)

Add `"offline"` to `reservedHues.danger.states`. Change no other value.

### Icons (`apps/web/app/components/ds/icons.tsx`)

Import `Lock` and `LockOpen` from `lucide-react` and map the two new keys in the same way as the
existing Lucide keys.

### Status badge (`apps/web/app/components/ds/status-badge.tsx`)

Add an optional `detail?: string` prop. When it is non-empty after trimming, render
`{entry.label}: {detail}` as the pill text. Otherwise render the label alone, as today. No other
behaviour changes. The VM lock call is
`<StatusBadge family="VM lock" state="locked" detail={vm.lock} />`, which renders
`locked: backup`. The state key is always `locked`, so an unseen lock value never reaches the
fallback and never warns.

### Routes

- `routes/inventory.tsx`:
  - The node header renders `<StatusBadge family="Node" state={node.status} />`.
  - The VM row renders the VM lock pill when `vm.lock` is truthy.
  - Remove the `Badge` import.
- `routes/vms.$vmid.tsx`: the header renders the `locked` pill with detail when `vm.lock` is
  truthy, else the `unlocked` pill. Remove the `Badge` import.
- `routes/agent-keys.tsx`: the status cell renders
  `<StatusBadge family="Agent key" state={key.revokedAt ? "revoked" : "active"} />`. Remove the
  `Badge` import.
- After these edits, `grep -rn "components/ui/badge" apps/web/app/routes` returns nothing (FR-007).
  Leave `components/ui/badge.tsx` in place; only its route uses go.

### Gallery and counts

- `routes/design.tsx` iterates `STATES`, so the new families appear in the matrix and in the
  greyscale strip without structural change. Add one sample row under the states matrix showing
  `<StatusBadge family="VM lock" state="locked" detail="backup" />`. Any gallery text that states
  a count must state 35 entries in 10 families.
- `e2e/gallery.spec.ts`: the count assertion changes from 28 to 35.
- `docs/design/design-system/README.md`:
  - "28 entries" becomes "35 entries".
  - Add the three families to the family table.
  - Document the `detail` prop.
- `docs/design/design-system/token-check-report.md`: regenerate it by running
  `node scripts/check-tokens.mjs`. Never edit it by hand.
- `specs/002-design-system/`: append a dated amendment note at the end of `spec.md`. The note says
  that TASK-10 (spec 004) added three families, that the table now holds 35 entries in 10 families,
  and that the T034 exception is closed. Do not edit the accepted text, `plan.md` or `tasks.md` of
  spec 002.

### Tests (`apps/web/test/status-badge.test.tsx`)

- The existing `it.each(STATES…)` covers every new entry's icon, label, hue and rung
  automatically.
- Add cases for:
  - `detail` renders `locked: backup`.
  - An unseen lock value (`snapshot-delete`) renders `locked: snapshot-delete` without
    `console.warn`.
  - An empty `detail` renders the label alone.

## Project Structure

### Documentation (this feature)

```text
specs/004-state-families/
├── spec.md
├── plan.md
├── quickstart.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/web/app/lib/states.ts                    # families, icon keys, entries
apps/web/app/styles/contrast-pairs.json       # offline joins reserved danger states
apps/web/app/components/ds/icons.tsx          # Lock, LockOpen
apps/web/app/components/ds/status-badge.tsx   # detail prop
apps/web/app/routes/{inventory,vms.$vmid,agent-keys,design}.tsx
apps/web/test/status-badge.test.tsx
e2e/gallery.spec.ts
docs/design/design-system/{README.md,token-check-report.md}
specs/002-design-system/spec.md               # amendment note only
```

**Structure Decision**: existing web app; no new modules.

## Complexity Tracking

No violations.
