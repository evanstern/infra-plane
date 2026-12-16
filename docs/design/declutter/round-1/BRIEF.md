# Declutter, design round 1: the plan page and the runbook page

Task: TASK-158. Opened 2026-12-16 on the operator's word, during live testing:

> The page is VERY busy and it's hard to determine what backup is being used, or any of the info
> you're asking for. The plan is detailed but takes up a lot of space and should be minimized by
> default, summarized (using AI maybe) and the steps should be collapsed and explorable with
> details on-click. Essentially, hide as much as you can and show only what must be shown.

He asked for this as a general rule for a design pass over the whole app, in phases. This round is
phase 1: the two pages that slowed the live test most.

## The rule this pass applies

**Show only what the operator must see to decide or to know what happened. Everything else is one
click away, never gone.** A page states its subject in plain words first. Identifiers, file names,
raw parameters, logs and history are real and reachable, and closed by default.

## What is true today

Plan page (`apps/web/app/routes/plans.$id.tsx`, `PlanCard` in `packages/ui`):

- The title is the action id ("Plan: drill.run" when the action has no entry in `ACTION_TEXT`).
- The backup a drill uses appears only as its archive file name, in several places.
- The temporary VM id a drill will use is not on the page before Apply.
- Steps render as their raw parameters and take most of the page. Target, warnings, checks,
  steps, the raw change, the drift fingerprint and the trail table (nine columns) are all open.
- A host command's output is not on the plan page; only the exit code is.
- The bar under the task log looks like progress and is fixed at 30%.
- Approve and Apply are two steps. After Approve, nothing says the plan still has to be applied.
  The same gap shows in the chat plan block.

Runbook page (`apps/web/app/components/runbooks/runbook-page.tsx`):

- "Run step 1" in the run banner and "Run step" in the step row do the same thing.
- "Run to next write" does not say what it does.
- After Confirm on a command step, the step shows one line with a link to the plan. It is easy to
  miss that a plan is waiting, and the operator started a second run by accident.
- Each command step is its own plan on its own page: two small commands took three plans across
  three pages. The operator wants the whole flow on one page: command, approve, apply, output.

## Rules every option obeys

- **Every external change is still a plan** (ADR-0009): plan, approve, apply, at the gate. No
  option removes a gate step. Options change where the steps are shown and how many clicks and
  pages they take.
- **The raw change stays reachable from every approval** (SPEC.md §3, principle 4). This round
  proposes changing "always in view" (SPEC.md §8.1, TASK-86) to "one click away, and opened for
  you when the plan is destructive". That is question Q1.
- **A destructive plan keeps the amber band, the loss list and the two-step guard**, open, as
  built. Decluttering applies to what is safe to fold.
- **The summary is built from the plan's own data**, not written by a model (question Q2).
- Signal tokens and the confirmed frame (`docs/design/product/confirmed/`), unchanged.
- Placeholders only (`vm-example-05`, `example.internal`). Public repository.

## Proposals that hold in every option

These are drawn the same way in A, B and C. The operator can accept or refuse each on its own.

| #   | Proposal                                                                                                                                                                                                       | Fixes                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| P1  | **A plan brief**: a plain-words title, one sentence, and three to six key facts. Each action family declares its facts (a drill: which backup, which temporary VM, what it touches, how long, what it leaves). | "drill.run" title; backup as a file name; temp VM id missing      |
| P2  | **Things are named the way a person names them.** A backup is its time and size; the file name is one click away.                                                                                              | Long file names in several places                                 |
| P3  | **Steps are one line each**, in words, with state and time. Parameters, raw JSON and output open on click.                                                                                                     | Raw JSON steps filling the page                                   |
| P4  | **Real progress**: "Step 3 of 5", the step's own percent when the source reports one, elapsed time otherwise. No bar without a number behind it.                                                               | The fixed 30% bar                                                 |
| P5  | **Output lives with its step**, on the plan page and the runbook page: the last lines shown, the rest on click.                                                                                                | Command output missing from the plan page                         |
| P6  | **"Approved, not run yet" is a state with its own band and one button.** For a plan that is not destructive, the main button is "Approve and run" (question Q3).                                               | Approved plans that nobody applies                                |
| P7  | **A runbook run has one main button**, and reads run on their own up to the next change. A run that is open says so, and the page offers "Continue", not a second "Run".                                       | Duplicate buttons; "Run to next write"; the accidental second run |
| P8  | **A runbook step's plan is shown in the step**: the exact command, where it runs, approve, output. No second page.                                                                                             | Three plans across three pages                                    |

## The options

All three draw the same drill plan (review, approved, running, done) and the same runbook
(before a run, stopped at a command, output shown, finished).

- **A. Drawers.** One column. The brief and the buttons, then closed drawers: Steps, Checks,
  Exactly what will run, What it touches, History. Things open in place.
- **B. Focus.** The page shows one stage at a time: review, then run, then result. One card, one
  question. The full plan is behind a single "Show the full plan".
- **C. Rail.** Two panes. A narrow rail holds the decision and never scrolls away; beside it,
  tabs for the detail. On a runbook the rail is the step list and the pane is the chosen step.

## Questions for the operator

- **Q1.** Fold the raw change by default on plans that are not destructive? (Recommended: yes.)
- **Q2.** Build the summary from the plan's data, or have a model write it? (Recommended: from
  the data, so the summary always matches what will run. A model can explain a plan when asked,
  in the assistant panel, marked as the assistant's words.)
- **Q3.** "Approve and run" as one button for plans that are not destructive? (Recommended: yes;
  two audit entries are still written. "Approve only" stays for approving now and running later.)
- **Q4.** May a runbook run ask for one approval covering all its commands, shown in full up
  front? (Recommended: offer it as a choice when the run starts, for commands only, never for a
  destructive step; a failed command stops the run. Needs an ADR: it changes what one approval
  covers.)
- **Q5.** Which option, for the plan page and for the runbook page? They can differ.

## After the pick

A decision record in `docs/decisions/task-158-declutter-plan-runbook.md`, then specs written
against the choice and carded as sweepable tasks. The later phases of the full-app run-through
are listed in `../PHASES.md`.
