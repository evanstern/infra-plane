# Spec 151: The Automation page is a Needs you list, then four tabs

Card: TASK-181. Decision: `docs/decisions/task-158-declutter-automation.md` (Q2, Q4, "The Automation
page"). Mock-up: `docs/design/declutter/phase-3/round-1/index.html` (sources `src/option.mjs`,
`src/phase-3.css`; screen "Automation, as proposed", compared with "as it is today").

## What is built

1. **Needs you.** Above the tabs, a short list headed "Needs you" names, one line each with a link:
   - each run that waits on the operator (run state `waiting`, or whatever state the run list already
     uses for "waits"; see `isRunFinal` and `~/lib/agents`), as "<what was asked> waits for you",
     linking to the run page;
   - each schedule whose last run failed (`lastRun.state` failed), as "<title>: last run failed
     <time>", linking to `/agents#schedules` and opening that schedule's row
     (`#<scheduleDomId>` anchor) where possible.
   The list is absent (not an empty heading) when nothing needs the operator.
2. **Tabs.** Runs, Schedules, Runbooks, Reports are tabs of one tablist (`SectionTabs`, see below).
   One tab panel shows at a time. A tab shows a count only when something in it needs the operator
   (Runs: waiting runs; Schedules: schedules whose last run failed); no count otherwise. The page
   opens on **Runs**. The row of in-page links in the head is removed (the tabs replace it).
3. **Deep links.** `#runs`, `#schedules`, `#runbooks`, `#reports` select the matching tab, after the
   load and on every later hash change, and move focus to the tab panel's heading as the current
   `useSectionFocus` does. `?new=schedule` selects Schedules and opens the new schedule form. Choosing
   a tab updates the hash (replace, not push) so the link can be shared. The Inbox links
   (`run-waiting`, `schedule-failed` kinds) keep working.
4. **One-line rows.**
   - A run is one line: state pill, what was asked, one fact (the run kind, or the result in short
     for a finished run, or tool calls count, whichever the mock-up shows; take the mock-up's), the
     agent (`ActorTag`), when. The six-column table becomes a list of one-line rows (a table is fine
     if it reads as one line per run at 1440 and wraps cleanly at 390).
   - A runbook says in words whether it can be run from here ("Can be run from here", "Read only, no
     steps run from here", or "N steps cannot run" as the mock-up words it) and its last run; its
     source path moves off the row (it is on the runbook page).
   - A report shows one line of what it found (its first finding or summary line as the API already
     returns it; if the list API has no such field, add the shortest one to the report list contract
     in `packages/contracts` with a zod schema and fill it from the report's first fact) in place of
     the count of facts, and when it was written.
   - Schedule rows are TASK-182's and are not changed here.
5. **Agent keys.** The "Agent keys" link leaves the page head and stays as a quiet link at the foot of
   the page (Q4: until Settings' Access tab lands in TASK-192).
6. **SectionTabs.** Add `packages/ui/src/components/ds/section-tabs.tsx` exporting `SectionTabs`:
   props `tabs: { id: string; label: string; count?: number }[]`, `value`, `onValueChange`,
   `label` (aria-label of the tablist), and children panels via a render prop or `panels` record.
   WAI-ARIA tablist: `role="tablist"`, `role="tab"` with `aria-selected`/`aria-controls`,
   `role="tabpanel"` with `aria-labelledby`; Left/Right/Home/End move and select; only the selected
   tab is in the tab order. The count renders as a small mono number with an accessible text
   ("3 need you"). Styling from the mock-up's `.tabs` in the declutter round CSS, with Signal tokens
   only (`pnpm tokens` must pass). Lane A builds the same file with the same name and API for the plan
   page; keep the API exactly as written here. Unit test it in packages/ui (or apps/web tests, as
   the repo's other ds components are tested).

## Acceptance

- SC1. The page shows one section at a time, as tabs, and opens on Runs. (AC1)
- SC2. The Needs you list names waiting runs and schedules whose last run failed, with counts on their
  tabs, and is absent when there are none. (AC2)
- SC3. `#runs`, `#schedules`, `#runbooks`, `#reports` and `?new=schedule` select the matching tab; the
  Inbox links still land. (AC3)
- SC4. Rows are one line as above; Agent keys is at the foot.
- SC5. Web tests and e2e walks (`e2e/agents.spec.ts`, `schedules`, `runbooks`, `reports`,
  `investigator`, `paperclip`, `hygiene` and any other spec that scrolls to a section of `/agents`)
  updated so they select the tab first; no test skipped. `docs/help/agents.md` describes the tabs and
  the Needs you list.
- SC6. `pnpm check` green; screenshots at 1440 and 390, light and dark, with and without Needs you
  items, in `/mnt/project-files/declutter-build/task-181/`.
