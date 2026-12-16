---

task: TASK-158
title: Declutter, phase 1 — the plan page and the runbook page are a brief, then tabs
date: 2026-12-16
status: Decided
decided-by: operator
---

# The plan page and the runbook page: a brief on top, sections as tabs, steps one line each

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
the pdlc design-rounds convention of `docs/decisions/<task>-<topic>.md`. Two of its answers change
what an approval is or covers, and each needs an ADR of its own before it is built (see "What the
build inherits").

## The rule

The operator set it during the live test of 2026-12-16, for these pages and for the whole app:

> Hide as much as you can and show only what must be shown.

Read as: a page shows what the operator must see to decide or to know what happened. Everything
else is real, reachable in one click, and closed by default.

## Decision

From design rounds 1 and 2 ([round 1 brief](../design/declutter/round-1/BRIEF.md),
[round 1 comparison](../design/declutter/round-1/index.html),
[round 2 brief](../design/declutter/round-2/BRIEF.md),
[round 2 mock-up](../design/declutter/round-2/index.html)) the operator chose **A, Drawers, with
its sections as tabs** (2026-12-16).

- **Round 1.** Of A Drawers, B Focus and C Rail he chose A, and rejected its stack of closed
  drawers: five rows that look alike read as five steps, not as sections with different purposes.
- **Round 2.** The sections became a tab bar. "I like it." One change: JSON is shown formatted.

The page, top to bottom:

1. **The brief**: a plain-words title, the state, one sentence, three to six key facts.
2. **The buttons** of the current state, and the band or the progress line when there is one.
3. **Tabs**. On a plan: Steps, Checks, Exactly what will run, What it touches, History. On a
   runbook: Steps, About this runbook, Earlier runs. Steps is selected.

Only a step opens in place. A row with a number and a state is a step, and nothing else on the
page looks like one. That is the lesson of round 1 and it binds later phases: **rows that open in
place are one kind of thing; sections of different purpose are tabs.**

## The eight proposals, all accepted

| #   | What is built                                                                                                                                              | Live-test finding it settles                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| P1  | A plan brief: title, one sentence and key facts, declared by each action family                                                                            | The title "drill.run"; the temp VM id missing before Apply                  |
| P2  | Things named the way a person names them; a backup is its time and size, its file name one click away                                                      | The backup shown only as a long file name, in several places                |
| P3  | Steps one line each, in words, with state and time; parameters, raw JSON and output on click                                                               | Raw JSON steps taking most of the page                                      |
| P4  | Real progress: "Step 3 of 5", the step's own figure when its source reports one, elapsed time otherwise                                                    | The bar fixed at 30%                                                        |
| P5  | Output lives with its step, on the plan page and the runbook page                                                                                          | Host command output missing from the plan page                              |
| P6  | "Approved, not run yet" is a state with its own band and one button                                                                                        | An approved plan that nobody applies                                        |
| P7  | A run has one main button; steps that only read run on their own up to the next command; an open run says it is waiting and the page offers to continue it | "Run step 1" and "Run step"; "Run to next write"; the accidental second run |
| P8  | A runbook command's plan is shown in the step: exact text, where it runs, approve, output                                                                  | Two commands, three plans, three pages                                      |

## The four answers

The operator confirmed each as recommended (decision card, 2026-12-16).

| #   | Question                                                        | Answer                                                                                                                                                                                   | What it changes                                                                                                                                                |
| --- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Fold the raw change when a plan is not destructive?             | Yes. It is the tab "Exactly what will run". On a destructive plan it stays open in view, with the amber band, the loss list and the two-step guard, as built                             | SPEC.md §8.1, which says the raw change is "always in view" (TASK-86, I7). SPEC.md §3 principle 4 stands: every approval can reach the raw change in one click |
| Q2  | Summary from the plan's data, or written by a model?            | From the data. The brief is built by the gate from the plan's own parameters, so it cannot disagree with what runs. The assistant may explain a plan when asked, marked as its own words | A new part of the plan contract: each action family declares its brief                                                                                         |
| Q3  | "Approve and run" as one button when a plan is not destructive? | Yes. Approve and apply are still two gate steps and two audit entries. "Approve only" stays. A destructive plan keeps two separate steps                                                 | How ADR-0009's approve and apply are offered. Needs an ADR                                                                                                     |
| Q4  | One approval covering all of a run's commands?                  | Offered as a choice when the run starts: every command is shown in full first. Commands only, never a destructive step. A failed command stops the run                                   | What one approval covers. Needs an ADR before any build                                                                                                        |

## One rule from round 2

**JSON is shown formatted**: two-space indents, every brace on its own line. This holds for every
JSON view in the app, not only the plan page.

## What stays as built

- Every external change is a plan: plan, approve, apply, at the gate (ADR-0009).
- A destructive plan: the amber band, the loss list, the two-step guard, all open.
- The drift check at apply, the plan's expiry, the sole-approver notices.
- The frame. The one change to it is the operator's from the same live test: the top bar's
  "Agents" is "Automation".

## What the build inherits

Cards, in dependency order. Each is specified at sweep time against the round 2 mock-up.

| Card     | Builds                                                                                                                                                       | Needs first                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| TASK-159 | The plan brief in the plan contract, declared per action family (P1, P2, Q2)                                                                                 | —                            |
| TASK-160 | The plan page: brief, buttons, tabs; steps one line each; formatted JSON; the raw change as a tab, open on a destructive plan; SPEC.md §8.1 amended (P3, Q1) | TASK-159                     |
| TASK-161 | Real progress and each step's output on the plan page; the fixed bar removed (P4, P5)                                                                        | TASK-160                     |
| TASK-162 | ADR, then build: "Approved, not run yet" band and "Approve and run" (P6, Q3)                                                                                 | TASK-160                     |
| TASK-163 | The runbook page: tabs, one main button, reads run on their own, the open-run guard (P7)                                                                     | —                            |
| TASK-164 | A runbook command's plan in its step: approve, run and output in place (P8)                                                                                  | TASK-159, TASK-162, TASK-163 |
| TASK-165 | ADR, then build: one approval for a run's commands (Q4)                                                                                                      | TASK-164                     |
| TASK-166 | The top bar's "Agents" renamed "Automation"                                                                                                                  | —                            |

## Next

Phase 2 of the run-through ([PHASES.md](../design/declutter/PHASES.md)): everywhere a plan shows
outside its page. It reuses the brief, so the chat plan block's missing "still has to be applied"
is settled there with TASK-162's band.
