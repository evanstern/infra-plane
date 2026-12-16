# Spec 143: The plan page — brief, buttons, tabs, steps one line each

Card: TASK-160. Decision: `docs/decisions/task-158-declutter-plan-runbook.md` (P3, Q1, the JSON rule).
Mock-up: `docs/design/declutter/round-2/index.html` (sources `docs/design/declutter/round-2/src/option.mjs`
and `docs/design/declutter/round-1/src/content.mjs`). Builds on spec 140 (the plan brief).

## What is built

1. **Page order** (`apps/web/app/routes/plans.$id.tsx`, `packages/ui` `PlanCard`):
   breadcrumbs; the head (brief title, state pill, who proposed it, expiry); the brief's sentence;
   the facts (label, value, detail as muted fine print); the buttons of the state; then tabs.
   A plan without a brief (older plans) falls back to today's title and summary.
2. **Tabs**: Steps (selected), Checks, Exactly what will run, What it touches, History. A tab with
   nothing behind it is hidden. Tabs are shadcn Tabs; the selected tab is in the URL hash
   (`#steps`, `#checks`, `#raw`, `#touches`, `#history`) so a link can open one.
   - Steps: one line per step in words: number, a plain label from the step kind, state, time.
     A row opens in place to its parameters (labelled rows) and its raw JSON. Only steps open in place.
   - Checks: the drift check fields and prechecks, the warnings to override (spec 081).
   - Exactly what will run: the raw change (ADR-0080 decision 6 labelled values, command, diff, raw action JSON).
   - What it touches: blast radius, backup disks and estimate, the snapshot guard sentence.
   - History: the audit trail and the approval line.
3. **Destructive plans**: the amber band, the loss list and the two-step guard stay above the tabs as
   built, and the raw change is shown open in view (not only a tab). SPEC.md §8.1 (in
   `docs/design/product/SPEC.md`) is amended: the raw change is a tab on a plan that is not
   destructive and stays in view on a destructive one; every approval reaches it in one click.
4. **Formatted JSON everywhere**: one helper `formatJson(value)` in `packages/ui` =
   `JSON.stringify(value, null, 2)` rendered in a `<pre>` block; every JSON view in apps/web and
   packages/ui uses it (grep for `JSON.stringify(` in rendering code).
5. The chat plan block (`plan-block.tsx`) is not redesigned here (TASK-177), but uses `formatJson`.
6. Progress and step output are TASK-161; Approve and run and the approved band are TASK-162: keep
   today's buttons and progress, moved into the new order.

## Acceptance

- SC1. The plan page matches the round 2 mock-up in light and dark, at 1440 and 390 (screenshots of a
  pending drill plan, an applied plan and a destructive rollback plan).
- SC2. A destructive plan still shows its band, loss list, guard and raw change open; SPEC.md §8.1 amended.
- SC3. Every JSON view uses `formatJson`.
- SC4. Web tests for the tabs, hash selection, the fallback without a brief, the destructive layout;
  e2e walks on plan pages updated; `pnpm check` green.
