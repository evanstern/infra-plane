# Feature Specification: Find schedules and the weekly digest

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-122 · **Spec:** 100
**Status:** Final (bug card; its acceptance criteria are the scope, W4-OC-1).

## Context

Live test 5 (2026-12-12): the operator could not find where to create a schedule or open the
weekly digest. Both sit on the Agents page under the headings Schedules and Reports; nothing in
the main navigation names them. (How-to answers from the app's own docs are lane A's TASK-123.)

## Design decisions

- **D1. Command bar.** Go to gains page entries with search keywords (in
  `apps/web/app/lib/command-search.ts`): "Schedules" (keywords schedule, cron, job, timer) opens
  the Agents page at its Schedules section; "New schedule" opens the schedule form directly;
  "Weekly digest" (keywords digest, report, weekly, summary) opens the latest digest report, or
  the Reports section with its empty state when none exists; "Reports" opens the Reports
  section. Typing "schedule" or "digest" lists them.
- **D2. Agents page sections.** The Agents page gets a section nav at the top (Runs,
  Schedules, Reports) as in-page links with stable anchors (`#runs`, `#schedules`,
  `#reports`), and the page subtitle says what lives there ("Agent runs, schedules and
  reports"). The top-bar item keeps the label "Agents" and gains a tooltip and accessible
  description "Agent runs, schedules and reports".
- **D3. Deep links.** `/agents?new=schedule` opens the schedule form; `/agents#schedules` and
  `/agents#reports` scroll to and focus the section heading after load.

## Acceptance criteria

1. The command bar lists Schedules and the weekly digest under Go to when the operator types
   schedule or digest.
2. The main navigation, or a page it names, makes clear where schedules and reports are.
3. A browser test opens the schedule form and the latest digest from the command bar.
