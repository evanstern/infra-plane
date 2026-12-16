# Spec 150: A schedule row is one line with one button; the rest is in a menu

Card: TASK-182. Decision: `docs/decisions/task-158-declutter-automation.md` (Q3, and "A schedule row
opens in place to its last runs. It is the only row on the page that opens"). Mock-up:
`docs/design/declutter/phase-3/round-1/index.html` (sources `src/option.mjs`, `src/phase-3.css`;
Automation "as proposed", Schedules tab).

## What is built

1. **One line.** A schedule row reads, in one line at wide widths: title (the job title under it in
   muted text, or after it), cadence in words, next run (or "Paused" in muted text with the Pause
   icon, never a pill), and the last result (the Step pill and its time, or "Never run"). At 390 px
   the same facts wrap under the title.
2. **The row opens in place.** The whole summary line is the toggle (a button spanning the line, with
   a chevron that turns), `aria-expanded` and `aria-controls` pointing at the runs region. Opening it
   shows the schedule's last runs (the existing `RunList`). The separate "Runs" button is removed.
3. **One button.** The row shows one visible button: **Run now** when the schedule is enabled,
   **Resume** when it is paused. Its accessible name keeps the schedule's title
   (`Run now, <title>` / `Resume, <title>`).
4. **A menu for the rest.** A "More actions, <title>" icon button (ellipsis, `DropdownMenu` from
   `packages/ui/src/components/ui/dropdown-menu.tsx`) holds **Edit**, **Pause** (only when enabled)
   and **Delete**. Delete is styled as destructive and still opens the existing delete confirmation
   (`delete-dialog.tsx`); Edit still opens the existing form under the row.
5. Pressing the button or the menu does not toggle the row. The row's `id` anchor (`scheduleDomId`)
   that the Inbox links to is unchanged, and `:target` still highlights it.
6. Busy state disables the button and the menu trigger as today.

Nothing else changes: the schedule form, delete confirmation, weekly digest suggestion, the section's
heading and its "New schedule" entry stay as built (TASK-181 moves the section into a tab).

## Acceptance

- SC1. A schedule row shows one button (Run now / Resume) and a menu with Edit, Pause (when enabled)
  and Delete; Delete still asks for confirmation. (AC1)
- SC2. Activating the row's summary line opens and closes its last runs in place. (AC2)
- SC3. Web unit tests (`apps/web/test/schedules.test.tsx`) and `e2e/schedules.spec.ts` updated to the
  new controls; no test skipped. `docs/help/create-a-schedule.md` (and any help note naming the
  row's buttons) describes the menu.
- SC4. `pnpm check` green; screenshots at 1440 and 390, light and dark, row closed, row open, and menu
  open, in `/mnt/project-files/declutter-build/task-182/`.
