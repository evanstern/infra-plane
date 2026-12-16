---

task: TASK-158
title: Declutter, phase 7 — the incident page is a brief, the fix in place, and tabs
date: 2026-12-16
status: Decided
decided-by: operator
---

# The incident page, and the screens that stay

This is a product design decision, not an architecture decision, so it is not an ADR. It is the
last record of the run-through; the others are `task-158-declutter-*.md` in this folder.

## Decision

From phase 7, design round 1 ([brief](../design/declutter/phase-7/round-1/BRIEF.md),
[mock-up](../design/declutter/phase-7/round-1/index.html)) the operator confirmed the design as
drawn, with all four questions as recommended (decision card, 2026-12-16).

- **A brief on top**: the title and the state; one sentence on where the incident stands; what it
  touches, since when, and the reading that shows the problem now.
- **The plan that would fix it** is on the page as its block, with its buttons.
- **Tabs**: What happened, Evidence, Plans, Postmortem. The page opens on What happened.
- **Notes are entries of What happened**, in order with every other event.
- **Members** are behind a link on the Evidence tab.

## The four answers

| #   | Question                                                          | Answer                                                                                  |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Q1  | Tabs for the incident's sections, opening on What happened?       | Yes                                                                                     |
| Q2  | Do notes become entries of the timeline?                          | Yes. The Notes section goes; the form to add a note is under the list                   |
| Q3  | Is the plan that would fix it shown on the page with its buttons? | Yes, for a plan that is not destructive. A destructive plan is approved on its own page |
| Q4  | Do the Inbox, the Timeline and the assistant panel stay as built? | Yes, with phase 2's changes                                                             |

## What the build inherits

| Card     | Builds                                                                          | Needs first |
| -------- | ------------------------------------------------------------------------------- | ----------- |
| TASK-194 | The incident page: the brief, the plan's block, the tabs, notes in the timeline | TASK-177    |

## The run-through is complete

Every phase of [PHASES.md](../design/declutter/PHASES.md) has a decision record and its build is
carded. TASK-158 builds nothing; the cards are sweepable.
