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

**Every screen is the whole page as the confirmed design has it** (`docs/design/product/confirmed/`),
and what this round changes is inside a dashed outline tagged "Changed" or "New". The first draft
drew only the changed rows on bare pages; the operator read it as the pages losing their side
panes and controls (2026-12-16: "the sidebars are gone and lots of the controls are missing").
Nothing outside an outline changes. **A later phase's mock-up must do the same: draw the whole
page, mark the change.**

- **The plan block** (its own sheet, not a page). The brief's title, its state, one sentence and
  the first three facts, with the rest one click away. The buttons of the state. A foot with links
  to the plan page's tabs. In every state: waiting, approved and not run, running, finished. A
  destructive plan's block has no approve control, as built. It replaces today's chat plan block.
- **The Inbox.** The list and the evidence pane stay, with Ask, Snooze and Dismiss. In the
  evidence pane of a plan item, the block replaces the single "Review and approve" button, so a
  plan can be approved where the operator already is. In the list, an approved plan that has not
  run is an item under "Cannot wait" while its approval lasts.
- **The plans list.** The filter by VM stays. The status filter becomes tabs that open on "Needs
  you". A row is the state, the brief's title and its first fact, who and when.
- **The Timeline.** Filters and every other row stay. One row for one plan, saying where it
  ended; its events open in place.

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
