# Spec 149: Inbox — the plan block in the evidence pane; an approved plan not yet run is an item

Card: TASK-178. Decision: `docs/decisions/task-158-declutter-plans-elsewhere.md` (Q2).
Mock-up: `docs/design/declutter/phase-2/round-1/index.html` (Inbox, whole page with the pane). ADR-0130.
Builds on spec 147 (PlanBlock; its host API is in the component's doc comment).

## What is built

1. **The pane.** In the Inbox evidence pane of a plan item (the plan-pending kind and any kind whose
   evidence is a plan), the single "Review and approve" button is replaced by `PlanBlock` with its
   buttons: Approve and run, Approve only, Reject; Run now on an approved plan; progress and result in
   place. The host keeps `current` fresh (poll while applying), as chat does. The list, the pane and
   Ask, Snooze and Dismiss stay. A destructive plan's block links to its plan page (no controls).
2. **A new item kind** `plan.approved-not-run` (register it in the inbox item-kind registry with its
   evidence component, the way other kinds are registered): an approved plan with no apply started is an
   item under **Cannot wait** (the urgency group the Inbox uses for the most urgent items), titled from the
   brief ("Approved, not run: <brief title>"), until it runs (applying/applied), is rejected/withdrawn,
   or lapses (expired). The item is derived from plan state, so it appears and leaves without a manual
   write; follow how other derived kinds (e.g. pending plans) are computed.
3. The plan-pending item leaves the list as soon as its plan is approved (it becomes the new kind if
   nothing ran).
4. Counts in the top bar's Inbox badge include the new kind.

## Acceptance

- SC1. A plan item's evidence pane shows the plan block with its buttons.
- SC2. An approved plan that has not run is listed under Cannot wait, and leaves when it runs, is withdrawn
  or lapses (core tests for each transition).
- SC3. Web tests; Inbox e2e walk updated (approve only from the pane, see the new item, Run now, it
  leaves); screenshots of the Inbox with the pane at 1440 and 390, light and dark; `pnpm check` green.
