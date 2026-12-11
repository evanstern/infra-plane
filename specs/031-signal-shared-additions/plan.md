# Implementation Plan: Signal additions shared by the product screens

**Branch**: `claude/project-thread-moenit` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)
**Task**: TASK-101 | **Runbook**: `docs/design/product-build-sweep-2026-12-11-runbook.md`, lane A

## Summary

Extend Signal's gate and shared UI with the pieces no feature card owns: two names added to
the danger allowlist, a fifth state-table rule driven by declared view sets, four icon changes
in the built Backup flag family (operator Q5: all four), a Diff view, a count-as-text
component, and their gallery sections and README entries. No colour token is added.

## Technical Context

**Language/Version**: TypeScript (packages/ui, apps/web), Node ESM script (`scripts/check-tokens.mjs`)
**Primary Dependencies**: React 19, lucide-react 1.89.0 (has `FileX`, `ShieldX`, `ShieldQuestion`, `TrendingDown`), Tailwind, Vitest
**Testing**: Vitest in `packages/ui/test/`; `pnpm tokens`; e2e (Playwright) in CI only
**Constraints**: no new colour tokens; no danger or warn token in the Diff view; the warn-file
allowlist (`reservedHues.warn.files`) is not extended

## Constitution Check

- Public repository, placeholders only: the gallery's sample diff uses `example.internal` and
  placeholder file names. Pass.
- Design system is the single source of status presentation (spec 002): all changes go through
  `states.ts`, `contrast-pairs.json` and the gate. Pass.
- Tests first for behaviour changes: rule 5 and the rule 4 change get failing tests first. Pass.

## Design

### 1. The gate (`scripts/check-tokens.mjs`)

- Move the state-table rule checks (rules 1 to 5) into a pure module
  `scripts/lib/state-rules.mjs` exporting `checkStateRules(states, spec) → string[]` (failure
  messages). `check-tokens.mjs` calls it and feeds each message to `fail`. Messages for rules 1
  to 4 stay word-for-word as today.
- **Rule 5.** For each entry of `spec.viewSets` (`{ name, families }`): collect the solid-rung
  states whose family is in `families` (families absent from the table are simply not found);
  group by icon key; within a group, any two states from different families with different hues
  fail: `state table rule 5: view <name>: <Family>:<state> (<hue>) and <Family>:<state> (<hue>)
  share the solid rung and the icon <icon>`. Same family is rule 3's business, not rule 5's.
- Tests: `packages/ui/test/state-rules.test.ts` imports the module (relative path to
  `scripts/lib/state-rules.mjs`; add a `.d.mts` declaration beside it if the typecheck needs
  one) and asserts: the built `STATES` with the real `contrast-pairs.json` return no failures;
  each scenario of spec User Story 1 with small fixtures.
- Update the header comment of `check-tokens.mjs` to list rule 5.

### 2. Data (`packages/ui/src/styles/contrast-pairs.json`)

- `reservedHues.danger.states` gains `"expired"` and `"down"`.
- New top-level `viewSets`:
  `[{ "name": "Inbox", "families": ["Plan","Incident","Backup flag","Expiry","Check","Run","Drift","Update"] },
  { "name": "Coverage matrix", "families": ["Check","Verification","Backup flag","Restore proof","Expiry","Coverage","Drift"] }]`.
- Two text pairs: `["--fg", "--pill-neutral-bg", "diff: gutter mark on a removed line"]` and
  `["--fg", "--pill-ok-bg", "diff: added line text"]`.

### 3. State table (`packages/ui/src/lib/states.ts`, `components/ds/icons.tsx`)

- `IconKey` gains `FileX`, `ShieldX`, `ShieldQuestion`, `TrendingDown` only.
- Backup flag entries: `verification-failed` → `FileX`, `restore-failed` → `ShieldX`,
  `unproven` → `ShieldQuestion`, `size-drop` → `TrendingDown`. Hues and rungs unchanged.
- `icons.tsx` maps the four keys to the Lucide components.
- Update any test that asserts the old icons for these flags (`packages/ui/test/backups.test.tsx`,
  `status-badge.test.tsx`, apps/web tests) to the new keys.

### 4. Diff view (`packages/ui/src/components/ds/diff-view.tsx`)

- Props: `{ file: string; hunks: { header: string; lines: { kind: "context" | "added" | "removed"; text: string }[] }[]; className?: string }`.
- Markup: a `figure` with the file name line (mono, `--fg-muted` on `--bg-panel`) as its caption;
  each hunk header in mono on `--bg-sunken` (declared pair `--fg-muted`/`--bg-sunken`); each line
  a row with a one-character gutter and the text, `white-space: pre`, the block scrolling
  horizontally (`overflow-x-auto`).
  - context: `--fg` on `--bg-panel`, gutter blank.
  - added: `--fg` on `--pill-ok-bg`, gutter `+` in `--fg`, `<span class="sr-only">added: </span>`.
  - removed: `--pill-neutral-fg` text with `line-through` on `--pill-neutral-bg`, gutter `−`
    (U+2212) in `--fg`, `<span class="sr-only">removed: </span>`.
  - Gutter marks are `aria-hidden`.
- No hunks: the file name line and "No changes".
- Export it from the package's ds index the way sibling components are exported.
- Test `packages/ui/test/diff-view.test.tsx`: renders header, hunk header, the hidden words,
  strike-through class on removed text, gutter marks, "No changes"; the source file contains no
  `danger` or `warn` token (read the file text and assert).

### 5. Count as text (`packages/ui/src/components/ds/count-text.tsx`)

- Props: `{ label: string; count: number; describe: (n: number) => string }` (e.g.
  `describe = n => \`${n} items need you\``). Renders the label, a space, and the number in a span
  with `text-[var(--fg-muted)] tabular-nums`, inside an element with
  `aria-label={\`${label}, ${describe(count)}\`}`; the visible text is `aria-hidden` only if
  needed to avoid double reading. Zero is shown as "0".
- Usable inside a link (TASK-97 wraps it in its nav link). No hue, no bubble.
- Test `packages/ui/test/count-text.test.tsx`: visible text, accessible name, zero.

### 6. Gallery (`apps/web/app/routes/design.tsx`) and README

- Gallery sections (the route already renders both themes side by side or by toggle; follow
  how existing sections do it): "Diff view" with a placeholder change (a config file under
  `example.internal`, one hunk with context, two removed, two added lines, and an empty-diff
  example); "Count as text" with "Inbox 8", "Plans 2", "Agents 0" inside links; the Backup flag
  family is already in the state table section and picks up the new icons.
- `docs/design/design-system/README.md`: rule 4 wording (red means failure or refusal; the
  allowlist now includes `expired` and `down`); a rule 5 paragraph and how to declare a view
  set; Diff view and Count as text entries in the component list.
- Run `pnpm tokens` to regenerate `docs/design/design-system/token-check-report.md`.

## As built

- The state-rules module lives at `packages/ui/src/lib/state-rules.mjs` (with `state-rules.d.mts`),
  not `scripts/lib/`: the boundaries gate forbids a `packages/ui` test importing outside the
  package. `check-tokens.mjs` imports it from there.
- Count as text renders an `aria-hidden` visible span and an `sr-only` span with the full name
  (Biome's a11y lint rejects `aria-label` on a plain span).
- The gallery gained a small `#backup-flags` section for the flag family on its own.

## Files touched

`scripts/check-tokens.mjs`, new `scripts/lib/state-rules.mjs` (+ `.d.mts` if needed),
`packages/ui/src/styles/contrast-pairs.json`, `packages/ui/src/lib/states.ts`,
`packages/ui/src/components/ds/icons.tsx`, new `diff-view.tsx` and `count-text.tsx`,
the package's ds export index if one exists, tests in `packages/ui/test/`, `apps/web/app/routes/design.tsx`,
`docs/design/design-system/README.md`, `docs/design/design-system/token-check-report.md`,
web tests that assert the old flag icons.
