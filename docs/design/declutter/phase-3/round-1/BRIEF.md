# Declutter, phase 3, design round 1: the Automation page and the run page

Task: TASK-158. Phases 1 and 2 are decided: `docs/decisions/task-158-declutter-plan-runbook.md`,
`docs/decisions/task-158-declutter-plans-elsewhere.md`. The runbook page was settled in phase 1.

## What is true today

- **The Automation page** (`apps/web/app/routes/agents.tsx`, titled "Agents") is one long page of
  four stacked sections: Runs, Schedules, Runbooks, Reports. A row of in-page links names three of
  them and leaves Runbooks out. "Agent keys" is a link in the page head.
  - A run is six columns: state, kind, agent, what was asked, tool calls, started.
  - A schedule is its title, job, cadence, next run and last result, then five buttons: Runs,
    Edit, Pause or Resume, Run now, Delete.
  - A runbook is its title, its source path, "runnable steps" as "3 of 4", and its last run.
  - A report is its title, a count of facts, and when it was written.
  - Nothing on the page says which of these needs the operator.
- **The run page** (`apps/web/app/routes/agents.runs.$id.tsx`) is headed "Agent run" for every
  run. Under it: a row of six facts, a notice when the run waits, then a card each for Asked,
  Hypotheses, the runbook loaded, Proposed plans, Result, Pull requests and What it did. A proposed
  plan is a link to the plan page. A tool call leads with its tool id and its arguments.

## What this round draws

One design, by the rules the earlier phases settled: a brief on top, sections of different purpose
as tabs, rows one line each, only one kind of row opens in place, a plan shown as its block.

Both pages change as a whole, so the "outline the change" rule of phase 2 cannot mark a part. Each
page is drawn twice instead, whole, in the frame: **as proposed** and **as it is today**. The Screen
menu switches between them.

- **Automation, proposed.** A short "Needs you" list on top: a run that waits, a schedule whose
  last run failed. Then four tabs: Runs, Schedules, Runbooks, Reports, each with a count when
  something in it needs the operator.
  - A run is one line: state, what was asked, one fact, the agent, when.
  - A schedule is one line that opens to its last runs. It shows one button, Run now (Resume when
    paused). Edit, Pause and Delete are in a menu.
  - A runbook says in words whether it can be run from here. Its source path is on its page.
  - A report shows one line of what it found in place of the count of facts.
- **The run page, proposed.** The title is what was asked. Under it, the state, one sentence on
  where the run stands, and three facts. When the run waits on a plan, the plan block of phase 2
  is on the page with its buttons. Then tabs: What it did, What it thinks (an investigation's
  hypotheses), About this run.
  - A tool call is one line in words, its result. The tool id and the formatted request and
    answer open in place.
  - A finished run's sentence is its result, marked as the agent's own words.

## Questions for the operator

- **Q1.** May a plan an agent proposed be approved on the run page, in its block? (Recommended:
  yes for a plan that is not destructive, by phase 2's answer for chat and the Inbox. A
  destructive plan is still approved only on its own page.)
- **Q2.** Does Automation open on Runs, with the "Needs you" list above the tabs? (Recommended:
  yes. The other way is to open on whichever tab holds something that needs the operator.)
- **Q3.** One button on a schedule, with Edit, Pause and Delete in a menu? (Recommended: yes.
  Delete then takes two clicks and its confirmation, as today.)
- **Q4.** Do agent keys move to Settings, with the rest of access? (Recommended: yes. It is
  settled with the Settings pages in phase 6; until then a link stays at the foot of the page.)
