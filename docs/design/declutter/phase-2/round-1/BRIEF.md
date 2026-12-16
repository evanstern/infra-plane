# Declutter, phase 2, design round 1: a plan outside its own page

Task: TASK-158. Phase 1 is decided: `docs/decisions/task-158-declutter-plan-runbook.md`.

## What is true today

A plan shows in four places besides its page, and each describes it differently.

- **The chat plan block** (`packages/ui/src/components/ds/plan-block.tsx`): the plan id, "proposed
  by", the target, the expected result, steps as their kind ids (`drill.restore`), the blast
  radius, the raw change collapsed, Approve and Reject. After Approve one muted line says "Not
  applied yet. Apply on the plan page". The operator missed it in the live test of 2026-12-16.
- **The Inbox**: a pending plan is an item that links to the plan page. An approved plan that has
  not run is not an item, so nothing asks for it.
- **The plans list** (`apps/web/app/routes/plans.tsx`): a table of Created, Action (the action
  id), VM (a number), Status, Requested by, behind a filter form.
- **The Timeline**: one row for each event of a plan: proposed, approved, applied.

## What this round draws

One design, not three options: phase 1 settled the brief, and this phase is that brief cut to fit.
The one real choice is question Q1, drawn both ways.

- **The plan block.** The brief's title, its state, one sentence and the first three facts, with
  the rest of the facts one click away. The buttons of the state. A foot with links to the plan
  page's tabs. In every state: waiting, approved and not run, running, finished. A destructive
  plan's block has no approve control, as built.
- **The Inbox item.** A waiting plan opens in place to the same block. An approved plan that has
  not run is an item under "Cannot wait" while its approval lasts. A runbook step that waits is
  an item that opens to the step's own approval.
- **The plans list.** Tabs by state, opening on "Needs you". A row is the state, the brief's
  title and its first fact, who and when.
- **The Timeline.** One row for one plan, saying where it ended. Its events open in place.

The phase 1 lesson holds: rows that open in place are one kind of thing (Inbox items; Timeline
rows), and sections of different purpose are tabs (the plans list's states).

## Questions for the operator

- **Q1.** After "Approve only", may a plan that is not destructive be run from the block, in chat
  and in the Inbox? (Recommended: yes. It matches "Approve and run", and the run's progress and
  result then show where the operator already is. It changes SPEC.md §8.2, "Apply stays a second
  step, on the plan page".)
- **Q2.** Is an approved plan that has not run an Inbox item under "Cannot wait"? (Recommended:
  yes, until it runs, is withdrawn or lapses.)
- **Q3.** One Timeline row for one plan, its events opening in place? (Recommended: yes. Every
  event is still recorded and still in the audit trail.)
- **Q4.** Does the plans list open on "Needs you"? (Recommended: yes.)
