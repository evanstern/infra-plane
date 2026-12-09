---

task: TASK-9
title: Design system visual direction — Signal, with Geist Mono
date: 2026-12-09
status: Decided
decided-by: operator
---

# Design system visual direction: Signal, with Geist Mono

This is a product design decision, not an architecture decision, so it is not an ADR
(`docs/adr/` records architecture). It follows the pdlc design-rounds convention of
`docs/decisions/<task>-<topic>.md`.

## Decision

The operator chose **Option B, Signal**, from design round 1, with **Geist Mono** as the
monospace font. Sans stays Inter.

- Option file: [`docs/design/design-system/round-1/option-b.html`](../design/design-system/round-1/option-b.html)
- Overview of all three options: [`round-1/index.html`](../design/design-system/round-1/index.html)
- Contrast evidence: [`round-1/contrast-report.md`](../design/design-system/round-1/contrast-report.md)
- Serve the pages with `python3 -m http.server` from `docs/design/design-system/`.
  Opening them over `file://` leaves the sections empty, because the page scripts do not run.

### What Signal is

- **Thesis:** state is legible from across the room.
- **Pills on a lightness ladder.** A pale fill with dark text marks a passive state. A solid fill
  with light text marks a state that demands action.
- **Warm colours are reserved.** Amber means destructive, and only destructive. Red means
  failure or refusal, and only that.
- **Actor kind by shape.** An operator is a solid square avatar with an initial. An agent is a
  hexagon outline with its key name. An anonymous caller is a dashed circle with the label "anonymous" (confirmed in the round-1 state matrix).
- **Destructive approval.** A full-width amber band heads the plan. The approve guard has two
  steps: the operator first acknowledges what will be lost, then presses an amber
  "Approve rollback" button.
- **Wordmark.** Two stacked, offset parallelograms (blue over amber, the control plane over the
  data plane), followed by "infra-plane" set in Inter.

### State vocabulary (from round 1, binding unless the spec changes it with reason)

| Family        | State                                                                  | Icon                                                                        | Rung                                                          |
| ------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------- |
| VM            | running / stopped / paused / unknown                                   | full / ring / pause / unknown                                               | ok / neutral / violet / unknown                               |
| Plan          | pending / approved / rejected / expired / invalid / applying / applied | dashed / half / full-x / hourglass / ring-bang / three-quarter / full-check | action / info / neutral / neutral / danger-pale / action / ok |
| Outcome       | succeeded / failed / unknown                                           | full-check / full-x / unknown                                               | ok / danger / unknown                                         |
| Audit outcome | allowed / refused                                                      | ring-check / ban                                                            | ok / danger                                                   |
| Step          | pending / running / succeeded / failed / skipped / unknown             | dashed / half / full-check / full-x / skip / unknown                        | neutral / action / ok / danger / neutral / unknown            |
| Citation      | supported / unsupported / checking / stale                             | ring-check / ring-x / spinner / clock                                       | ok / danger / violet / stale                                  |
| Marker        | stale-data / destructive                                               | history / triangle                                                          | stale / warn                                                  |

In round 1, pills on the same rung differ by hue only, and the icon shape carries that
difference. Required modification 3 changes this. Every pill always shows its icon and its label.

## Rejected directions

The operator selected Signal without stating reasons for the rejections. The reasons below are
each option's own round-1 risk, which the selection did not overrule.

- **A — Graphite** (Linear-faithful calm, state by icon shape, one indigo accent). Rejected
  because it is too quiet: a destructive rollback did not look different enough from a reboot,
  which fails the highest-stakes surface (FR-014). Do not "calm Signal down" toward Graphite by
  removing solid pills or the destructive band; that direction was considered and declined.
- **C — Console** (mono-forward, bracketed tags, terminal feel). Rejected because it reads as a
  terminal skin and is the least approachable for non-technical readers. Do not convert
  prose or labels to monospace or uppercase micro-labels; monospace is for raw technical text.

### Rejected monospace fonts

- **JetBrains Mono** and **IBM Plex Mono** were compared in the same pages through the switcher.
  The operator chose Geist Mono and gave no reason. Geist Mono was confirmed loading and
  rendering in the Signal page (`option-b.html?mono=geist`) on 2026-12-09.

## Required modifications (operator, 2026-12-09)

The operator chose to decide now and to resolve these round-1 weak spots in the build, not in a
second round.

1. **Widen the dark-theme lightness ladder.** In round 1, dark-theme pill fills span relative
   luminance 0.015–0.145 (light theme: 0.119–0.838). Pale and solid rungs must separate clearly
   in dark mode too. The token work must set a minimum luminance gap between the pale group and
   the solid group in both themes, and `contrast.mjs` (or its successor) must check it.
2. **Keep red for failure only.** In round 1, the "What will be lost" heading on the approval
   screen is red. Loss is a destructive consequence, not a failure, so it uses the amber
   (warn/destructive) family.
3. **Add a mid rung to the lightness ladder.** A greyscale check of round 1 showed that most
   states inside one family share the pale rung (VM running / stopped / paused; plan approved /
   rejected / expired / invalid / applied), so only icon and label separate them. The ladder
   becomes three steps (pale / mid / solid). States shown side by side in one family must not
   all sit on one rung. CI checks a numeric minimum luminance gap between rungs in both themes.
   The operator chose this over accepting icon and label as the within-family separator.

## Addendum 2026-12-09: ladder values defined

The operator asked for the mid rung values before the build. `docs/design/design-system/derive-ladder.py`
derives them and writes `ladder.json` and `ladder-report.md`; `ladder-preview.html` shows every state
on its rung in both themes and in greyscale.

- **Mid rung (modification 3):** fills and text for the ok, info, violet and neutral families, each in
  its family's hue. Light mid fills sit at relative luminance 0.34; dark at 0.066.
- **Dark solids (modification 1):** action, danger and warn fills raised to luminance 0.165, so the dark
  ladder widens while white text stays at least 4.5:1.
- **Pale fills and light solids:** unchanged from round 1.
- **Checks, worst case across every hue family:** pale to mid 2.16:1 light, 1.58:1 dark; mid to solid
  1.86:1 light, 1.84:1 dark; pale to solid 4.05:1 light, 2.93:1 dark; text on every fill at least
  4.88:1. All meet spec 002 FR-003 and FR-005.

## Constraints the design must keep satisfying

Restated from the TASK-9 card (Phase 2 grounding). Implementation is checked against these.

- **C1 No site data** (ADR-0002, Principle I). Fixtures, stories and docs use `example.internal`,
  RFC 5737 addresses and `demo-*` names. Run `scripts/check-denylist.sh` before commit.
- **C2 Self-hosted fonts.** Inter and Geist Mono ship as woff2 files with their OFL-1.1 licence
  texts. No font CDN at run time.
- **C3 Stack** (TASK-7 plan; ADR-0012 in TASK-7's PR). React Router 8, React 19, Tailwind 4
  `@theme` tokens as CSS variables, shadcn/ui (Radix), Lucide icons, TanStack Table.
- **C4 Light and dark from day one.** Text contrast at least 4.5:1 in both themes, including
  pill text on pill fill. Non-text graphics at least 3:1.
- **C5 State by lightness and shape, not hue alone.** Every state pairs an icon with a label.
- **C6 Actor kind on every record.** Operator, agent and anonymous are distinct without colour.
  Only operators approve (FR-003).
- **C7 Destructive approval** (FR-014). Raw action and target, what will be lost, ordered steps
  (safety snapshot, then rollback), drift fingerprint, approver identity, guarded approve.
- **C8 Raw technical text** (URNs, tool arguments, task-log streams, audit hash-chain results)
  is set in Geist Mono, with tabular and slashed-zero numerals. (Round 1 used weights 400 and
  500 only, because IBM Plex Mono shipped only those files. That is not an operator constraint;
  the spec picks the weights.)
- **C9 Live vs last-known.** Stale data shows "last confirmed <time>" and offers no write
  actions (FR-006).
- **C10 Citation chips** show supported, unsupported, checking, and a stale badge (ADR-0010).
- **C11 Feel.** Linear: dense, calm, precise, keyboard-first (focus ring, `j`/`k`, `⌘K`, shortcut
  hints on buttons).

## Open questions for the spec

1. **Lucide mapping.** Round 1 drew Lucide-style icons by hand. Which Lucide icons map to each
   state, and which shapes (dashed circle, three-quarter circle) need custom icons?
2. **Wordmark asset.** Inline SVG component, static SVG files, or both? What favicon size and
   monochrome variant does it need?
3. **Unknown rung.** `unknown` has its own rung in round 1. Confirm it differs from `neutral` in
   lightness or shape in both themes.
4. **Two-step guard behaviour.** Keyboard path for both steps, and what resets the guard
   (plan version change, expiry, navigation).
5. **Stale rows in tables.** Signal shows stale rows on a sunken fill with a stale pill. Confirm
   that each state pill in a stale row also carries the stale marker.
6. **Relationship to TASK-7.** TASK-7's PR scaffolds `apps/web` and decides the stack in
   ADR-0012. Does the design system land as a package (`packages/ui`) that TASK-7 consumes, or
   inside `apps/web`? It depends on which PR merges first.
