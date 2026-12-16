---

task: TASK-158
title: Declutter, phase 2 — a plan outside its own page is its brief, with the buttons of its state
date: 2026-12-16
status: Decided
decided-by: operator
---

# A plan in chat, in the Inbox, in the plans list and on the Timeline

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
[the phase 1 record](task-158-declutter-plan-runbook.md) and reuses its plan brief.

## Decision

From phase 2, design round 1 ([brief](../design/declutter/phase-2/round-1/BRIEF.md),
[mock-up](../design/declutter/phase-2/round-1/index.html)) the operator confirmed the design as
drawn, with all four questions as recommended (decision card, 2026-12-16).

A plan is described the same way everywhere: by the brief that phase 1 gave it.

- **The plan block**, in chat and wherever a plan is embedded: the brief's title, its state, one
  sentence and the first three facts, with the rest one click away; the buttons of the state; a
  foot that links to the plan page's tabs. It has a form for each state: waiting, approved and
  not run, running, finished, rejected.
- **The Inbox.** The list and the evidence pane stay, with Ask, Snooze and Dismiss. In the
  evidence pane of a plan item the block replaces the single "Review and approve" button.
- **The plans list.** The filter by VM stays. The status filter becomes tabs. A row is the state,
  the brief's title and its first fact, who and when.
- **The Timeline.** Filters and every other row stay. A plan is one row that says where it ended.

## The four answers

| #   | Question                                                                        | Answer                                                                   | What it changes                                                                    |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Q1  | After "Approve only", may a plan that is not destructive be run from the block? | Yes, in chat and in the Inbox. Its progress and result show in the block | SPEC.md §8.2, "Apply stays a second step, on the plan page". TASK-162's ADR covers |
| Q2  | Is an approved plan that has not run an Inbox item under "Cannot wait"?         | Yes, until it runs, is withdrawn or lapses                               | The Inbox's sources                                                                |
| Q3  | One Timeline row for one plan, its events opening in place?                     | Yes. Every event is still recorded and still in the audit trail          | The Timeline's rows, not what is recorded                                          |
| Q4  | Does the plans list open on "Needs you"?                                        | Yes                                                                      | The list's default view                                                            |

## What stays as built

- A destructive plan is approved and run only on the plan page. Its block has no approve or run
  control.
- Approve and apply are two gate steps and two audit entries, wherever they are pressed.
- The guard of SPEC.md §8.2: the raw change is opened before Approve is enabled in a block.

## One rule from this round

The first draft drew only the changed rows on bare pages, and the operator read it as the pages
losing their side panes and controls. **A mock-up draws the whole page as the confirmed design has
it, and outlines only what changes, tagged "Changed" or "New", with one line saying what changes
here.** This binds every later phase.

## What the build inherits

Each card is specified at sweep time against the phase 2 mock-up.

| Card     | Builds                                                                                                 | Needs first        |
| -------- | ------------------------------------------------------------------------------------------------------ | ------------------ |
| TASK-177 | The plan block: the brief, the buttons of each state, run in place; SPEC.md §8.2 amended (Q1)          | TASK-159, TASK-162 |
| TASK-178 | The Inbox: the block in a plan item's evidence pane; an approved plan that has not run is an item (Q2) | TASK-177           |
| TASK-179 | The plans list: tabs that open on "Needs you", rows from the brief (Q4)                                | TASK-159           |
| TASK-180 | The Timeline: one row for one plan, its events opening in place (Q3)                                   | TASK-159           |

## Next

Phase 3 of the run-through ([PHASES.md](../design/declutter/PHASES.md)): the Automation pages.
