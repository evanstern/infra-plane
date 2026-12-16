# Plan 150

- `apps/web/app/components/schedules/schedule-row.tsx`: one-line summary as the toggle; one button;
  `DropdownMenu` with Edit / Pause / Delete. Keep `RowAction` and `onAction` so
  `schedules-section.tsx` needs no new wiring (it drops nothing but the Runs button's use).
- `apps/web/app/components/schedules/schedules-section.tsx`: only what the row's new props need.
- Tests: `apps/web/test/schedules.test.tsx` (button, menu items, Delete confirmation, toggle),
  `e2e/schedules.spec.ts` (and any other e2e that clicks a schedule's Edit/Pause/Delete/Runs).
- Help: `docs/help/create-a-schedule.md`, `docs/help/agents.md` where they name the row's buttons.
