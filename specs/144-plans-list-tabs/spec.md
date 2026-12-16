# Spec 144: Plans list — tabs that open on Needs you, rows from the brief

Card: TASK-179. Decision: `docs/decisions/task-158-declutter-plans-elsewhere.md` (Q4).
Mock-up: `docs/design/declutter/phase-2/round-1/index.html` (plans list). Builds on spec 140 (brief).

## What is built

1. `/plans` (`apps/web/app/routes/plans.tsx`): the status filter becomes tabs, using the shared
   `SectionTabs` (`packages/ui/src/components/ds/section-tabs.tsx`; if not yet on main, create it with
   props `tabs: {id,label,count?,content}[]`, `label`, `value?`, `defaultValue?`, `onValueChange?`,
   `hashSync?`, ARIA tablist with arrow keys — the same file and API TASK-160 adds; the second to
   merge reconciles). Tabs: **Needs you** (pending plans, and approved plans with no apply started),
   Running (applying), Finished (applied), Not run (rejected, expired, invalid), All.
2. The list opens on Needs you. If Needs you is empty it says so in one line and the page opens on All.
   Each tab shows a count. The selected tab is in the URL (`?status=` keeps working: an old status
   value selects the tab that holds it).
3. The filter by VM stays as built.
4. **A row** is: the state pill, the brief's title, its first fact (label: value), who proposed it and
   when (relative time, absolute on hover). It links to the plan page. A plan without a brief shows
   today's action text and target instead. No action id and no VM number as columns.
5. 390 width: the row wraps to two lines (title; fact, who and when).

## Acceptance

- SC1. The list opens on Needs you, with the other states as tabs; `?status=` deep links still work.
- SC2. A row shows the brief's title and first fact, not the action id.
- SC3. Web tests; e2e walks on /plans updated; screenshots at 1440 and 390, light and dark; `pnpm check` green.
