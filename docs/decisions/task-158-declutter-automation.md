---

task: TASK-158
title: Declutter, phase 3 — Automation is one list at a time, and a run is a brief with its plan in place
date: 2026-12-16
status: Decided
decided-by: operator
---

# The Automation page and the agent run page

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
the records of [phase 1](task-158-declutter-plan-runbook.md) and
[phase 2](task-158-declutter-plans-elsewhere.md) and applies their rules.

## Decision

From phase 3, design round 1 ([brief](../design/declutter/phase-3/round-1/BRIEF.md),
[mock-up](../design/declutter/phase-3/round-1/index.html)) the operator confirmed the design as
drawn, with all four questions as recommended (decision card, 2026-12-16).

**The Automation page**

- A short "Needs you" list on top: a run that waits, a schedule whose last run failed. It is
  absent when nothing needs the operator.
- Runs, Schedules, Runbooks and Reports are tabs. A tab carries a count when something in it
  needs the operator.
- Every row is one line. A run is its state, what was asked, one fact, the agent and when. A
  runbook says in words whether it can be run from here. A report shows one line of what it found.
- A schedule row opens in place to its last runs. It is the only row on the page that opens.

**The run page**

- The title is what was asked. Under it: the state, one sentence on where the run stands, three
  facts. A finished run's sentence is its result, marked as the agent's own words.
- A run that waits on a plan shows that plan's block, with its buttons.
- Tabs: What it did, What it thinks (an investigation's hypotheses), About this run.
- A tool call is one line in words, its result. Its tool id and the formatted request and answer
  open in place.

## The four answers

| #   | Question                                                         | Answer                                                                                     | What it changes                                                      |
| --- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Q1  | May a plan an agent proposed be approved on the run page?        | Yes, in its block, when the plan is not destructive. A destructive plan keeps its own page | The run page's "Only you approve it, on the plan page". Phase 2's Q1 |
| Q2  | Does Automation open on Runs, with "Needs you" above the tabs?   | Yes                                                                                        | The page's default view                                              |
| Q3  | One button on a schedule, with Edit, Pause and Delete in a menu? | Yes. Run now, or Resume when paused. Delete keeps its confirmation                         | The schedule row's five buttons                                      |
| Q4  | Do agent keys move to Settings?                                  | Yes. Phase 6 designs the Settings pages; until then a link stays at the foot of the page   | Where agent keys are reached from                                    |

## What stays as built

- An agent can propose a plan and cannot approve or run one.
- The deep links to the page's sections, and the link that opens the new schedule form.
- The schedule form, the delete confirmation, the weekly digest suggestion.
- The runbook page, settled in phase 1.

## One rule from this round

When a whole page changes, no part of it can be outlined as "the change". **Such a page is drawn
twice, whole and in the frame: as proposed and as it is today.** The "as it is today" drawing is
checked against the built component, not recalled.

## What the build inherits

Each card is specified at sweep time against the phase 3 mock-up.

| Card     | Builds                                                                                      | Needs first |
| -------- | ------------------------------------------------------------------------------------------- | ----------- |
| TASK-181 | The Automation page: the "Needs you" list, the four tabs, one-line rows (Q2)                | TASK-166    |
| TASK-182 | Schedules: one button on a row, the rest in a menu, the row opens to its runs (Q3)          | —           |
| TASK-183 | The run page: the brief, the proposed plan's block in place, tabs, tool calls in words (Q1) | TASK-177    |
| TASK-184 | Agent keys reached from Settings (Q4)                                                       | —           |

## Next

Phase 4 of the run-through ([PHASES.md](../design/declutter/PHASES.md)): the Estate entity pages.
