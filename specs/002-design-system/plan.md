# Implementation Plan: Design system — Signal

**Branch**: `task-9-design-system` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/002-design-system/spec.md`

**Decision record**: [`docs/decisions/task-9-design-direction.md`](../../docs/decisions/task-9-design-direction.md)

**Reference mocks**: [`docs/design/design-system/round-1/option-b.html`](../../docs/design/design-system/round-1/option-b.html)

## Summary

Build the Signal design system inside `apps/web`, on the stack TASK-7 established:

- Tokens as CSS custom properties per theme, exposed through Tailwind 4 `@theme`.
- A three-rung status ladder (pale, mid, solid) with a CI-checked luminance gap.
- Self-hosted Inter and Geist Mono.
- The wordmark as a component and as SVG files.
- Six anchor components, a gallery route, and adoption across TASK-7's screens.

## Technical Context

**Language/Version**: TypeScript on Node, as pinned by TASK-7 (ADR-0012)

**Primary Dependencies**: React Router 8, React 19, Tailwind 4, shadcn/ui (Radix), Lucide,
TanStack Table, TanStack Virtual (log windowing, new)

**Storage**: none. The theme choice persists in `localStorage` and a cookie, so server rendering
picks the right theme without a flash.

**Testing**: Vitest with Testing Library (components, guard logic); Playwright (gallery
screenshots in both themes, greyscale check, font network check); `scripts/check-tokens.mjs`
(contrast, rung gaps, colour reservation).

**Target Platform**: the `apps/web` server-rendered UI

**Constraints**: decision record C1–C11; no font CDN; contrast 4.5:1 text and 3:1 graphics

**Scale/Scope**: about 40 tokens per theme, 28 state entries, 3 actor kinds, 6 anchor components

## Dependency on TASK-7

- TASK-7 owns `apps/web`, the app shell, the routes and ADR-0012. None of it is on `main` yet.
- Implementation of this spec starts after TASK-7 merges. Rebase `task-9-design-system` onto
  `origin/main` at that point.
- TASK-7 still builds the plan review page (its T068, T081) and the audit pages. If TASK-7 merges
  them with stock shadcn badges, phase 6 below moves them onto the anchor components.
- Do not edit TASK-7's branch from this task.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- [x] **I. No site data:** the gallery, tests and docs use the round-1 fixture only
      (`example.internal`, RFC 5737 addresses, `demo-*` names). The CI data scan runs on the PR.
- [x] **II. Ports and adapters:** no port or adapter is added. UI components import no vendor
      SDK; Radix and Lucide are UI libraries already in the stack.
- [x] **III. Gate writes at the tool:** no new write path. The approval card calls TASK-7's
      existing approve and reject operations. The two-step guard adds friction in the UI only;
      the gate stays the enforcement point.
- [x] **IV. Cite or abstain:** N/A for behaviour. The citation chip renders ADR-0010's states;
      it adds no answer feature.
- [~] **V. Vertical slice:** one task (TASK-9), one spec, one PR. This is a cross-cutting
      foundation, not a user feature, so it has no API or MCP tools. It is complete when merged
      because every anchor component is adopted by a live screen (FR-020), except the citation
      chip. See Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/002-design-system/
├── spec.md
├── plan.md
└── tasks.md
docs/decisions/task-9-design-direction.md
docs/design/design-system/
├── round-1/                 # reference mocks, unchanged
├── fonts/                   # round-1 font files, unchanged
└── README.md                # design-system documentation (FR-022)
```

### Source Code

```text
apps/web/
├── public/fonts/            # inter-var.woff2, geist-mono-var.woff2, LICENSE-*.txt
├── public/brand/            # wordmark.svg, wordmark-mono.svg, mark.svg, favicon.svg
└── app/
    ├── styles/tokens.css    # [data-theme] token blocks + @theme mapping
    ├── styles/contrast-pairs.json
    ├── styles/fonts.css     # @font-face
    ├── lib/theme.ts         # theme resolution, persistence, no-flash script
    ├── lib/states.ts        # the state table (single source of truth)
    ├── components/ds/
    │   ├── status-badge.tsx
    │   ├── actor-tag.tsx
    │   ├── plan-card.tsx    # includes destructive band, loss list, step list, fingerprint
    │   ├── approve-guard.tsx
    │   ├── audit-row.tsx    # includes integrity banner
    │   ├── log-stream.tsx
    │   ├── citation-chip.tsx
    │   ├── stale-marker.tsx
    │   ├── wordmark.tsx
    │   └── icons.tsx        # custom icons: half circle, three-quarter circle
    └── routes/design.tsx    # gallery (FR-021)
scripts/check-tokens.mjs     # port of round-1 contrast.mjs plus rung and reservation checks
```

**Structure decision**: keep the design system in `apps/web` (decision record, open question 6).
`apps/web` is the only consumer, and shadcn's own convention places components in the app.
Extract a package when a second consumer appears.

## Ladder values

The mid rung and the dark solids are defined in `docs/design/design-system/ladder.json`,
derived by `derive-ladder.py` (decision record, addendum). `tokens.css` uses them as given.

## State table

`lib/states.ts` holds this table. The token check reads the rung and hue assignments from it.

| Family | State | Icon (Lucide unless marked) | Hue | Rung |
|---|---|---|---|---|
| VM | running | `Circle` (filled) | ok | mid |
| VM | stopped | `Circle` (ring) | neutral | pale |
| VM | paused | `CirclePause` | violet | mid |
| VM | unknown | `CircleHelp`, dashed border | unknown | pale |
| Plan | pending | `CircleDashed` | action | solid |
| Plan | approved | half circle (custom) | info | mid |
| Plan | rejected | `CircleX` | neutral | pale |
| Plan | expired | `Hourglass` | neutral | pale |
| Plan | invalid | `CircleAlert` | danger | pale |
| Plan | applying | three-quarter circle (custom) | action | solid |
| Plan | applied | `CircleCheck` (filled) | ok | mid |
| Outcome | succeeded | `CircleCheck` (filled) | ok | mid |
| Outcome | failed | `CircleX` (filled) | danger | solid |
| Outcome | unknown | `CircleHelp`, dashed border | unknown | pale |
| Audit outcome | allowed | `CircleCheck` (ring) | ok | mid |
| Audit outcome | refused | `Ban` | danger | solid |
| Step | pending | `CircleDashed` | neutral | pale |
| Step | running | half circle (custom) | action | solid |
| Step | succeeded | `CircleCheck` (filled) | ok | mid |
| Step | failed | `CircleX` (filled) | danger | solid |
| Step | skipped | `SkipForward` | neutral | pale |
| Step | unknown | `CircleHelp`, dashed border | unknown | pale |
| Citation | supported | `CircleCheck` (ring) | ok | mid |
| Citation | unsupported | `CircleX` (ring) | danger | solid |
| Citation | checking | `LoaderCircle` | violet | pale |
| Citation | stale | `Clock` | stale | pale |
| Marker | stale-data | `History` | stale | pale |
| Marker | destructive | `TriangleAlert` | warn | solid |

Rules the token check enforces on this table:

1. Each family uses at least two rungs.
2. No rung holds more than three states of one family.
3. States of one family that share a rung differ in icon.
4. The `warn` hue appears only on destructive entries. The `danger` hue appears only on
   failure, refusal, invalid and unsupported entries.

## Token check (`scripts/check-tokens.mjs`)

Port round-1 `contrast.mjs` and extend it. It fails when any of these is true:

- A pair in `contrast-pairs.json` is below its minimum (4.5:1 text, 3:1 graphic) in either theme.
- Adjacent rungs in one hue family have a luminance contrast ratio below 1.4:1, or pale and
  solid fall below 2.5:1, in either theme.
- A colour literal appears outside `tokens.css`, or a `var()` names an undefined token.
- The state table breaks a rule above.

It prints a Markdown report. CI runs it in `pnpm check`.

## Approve guard behaviour (decision record, open question 4)

1. Step 1 is a checkbox: "I understand <target> loses <loss summary>". Space toggles it.
2. Step 2 is the amber "Approve rollback" button, enabled only after step 1. Enter or Space
   activates it when focused. The global `⌘↵` shortcut does nothing on a destructive plan.
3. The guard resets when the plan version, status or expiry changes, or when the route changes.
4. Approve sends `{ planVersion }` as TASK-7's API already requires.

## Complexity Tracking

| Choice | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Principle V: no API or MCP surface | A design system is a cross-cutting UI foundation, not a user feature | Splitting it into each feature slice would let state vocabulary drift between slices |
| Citation chip ships with no product consumer | The operator named it an anchor component; the cited-answer slice will consume it | Deferring it would leave ADR-0010's visible states undesigned until that slice |
| Custom icons (half, three-quarter circle) | Lucide has no partial-fill circle; the state table needs distinct shapes | Reusing one Lucide icon for two states would break the shape rule |
