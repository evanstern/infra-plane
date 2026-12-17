# Spec 145: Timeline — one row for one plan, its events opening in place

Card: TASK-180. Decision: `docs/decisions/task-158-declutter-plans-elsewhere.md` (Q3).
Mock-up: `docs/design/declutter/phase-2/round-1/index.html` (Timeline row). Builds on spec 140 (brief).

## What is built

1. On `/timeline` (`apps/web/app/routes/timeline.tsx` and the timeline service/API that feeds it), a
   plan's events (proposed, approved, rejected, applying, applied, failed, expired) show as **one row**
   placed at the plan's latest event. The row says where the plan ended in words, e.g. "Restore drill
   of web-01 — applied, succeeded" (brief title, else today's action text), with who and when.
2. The row opens in place to the plan's events in order (time, what happened, who), and links to
   the plan page. Only these rows open in place on the Timeline.
3. Grouping happens where the timeline entries are built (server side if the API builds them, so
   pagination counts a plan once); a plan whose events straddle a page boundary still shows once,
   at its latest event.
4. Filters and every other row kind stay as built. A filter that matches any of a plan's events shows
   the plan's row.
5. The audit trail is unchanged: every event is still recorded (check the audit page and the plan's
   History tab still list them all).

## Acceptance

- SC1. A plan has one Timeline row with its events one click away.
- SC2. The audit trail still holds every event (test).
- SC3. Web/core/API tests; e2e walks on /timeline updated; screenshots at 1440 and 390, light and dark; `pnpm check` green.
