---

number: 0130
title: Approve and run as one press for a plan that is not destructive
date: 2026-12-16
status: Accepted
tags: [gate, plans, approval, ui]
---

# ADR-0130: Approve and run as one press for a plan that is not destructive

Supersedes the sentence "Apply stays a separate step" in decision 5 of ADR-0080. Every other
decision of ADR-0080, and all of ADR-0009, stands.

## Context

ADR-0009 makes every external change a plan that is proposed, approved and applied at the gate.
The UI has always offered approve and apply as two presses, often on two visits. In the live test
of 2026-12-15 and 16 the operator approved plans and then left them: an approved plan said nothing
about still having to be applied, and nothing ran. The declutter design pass (TASK-158, phase 1,
answer Q3, recorded in `docs/decisions/task-158-declutter-plan-runbook.md`) settled it: offer
"Approve and run" as one button on a plan that is not destructive, keep "Approve only", keep a
destructive plan at two separate steps, and give "approved, nothing has run yet" a band of its
own. That changes how ADR-0009's two steps are offered, so it is recorded here.

## Decision

1. **Two gate steps, one press.** On a pending plan whose `destructive` is false, the main button
   is "Approve and run". The press makes the two existing gate calls in order: approve the plan
   version on screen, then apply it. No combined gate operation is added. Each call is checked,
   audited and refused exactly as it is when pressed on its own, so the audit trail holds an
   approval entry and an apply entry, as before.
2. **Approve only stays.** "Approve only" sits beside it and records the approval without
   applying. Reject stays.
3. **A destructive plan is unchanged.** It is never offered "Approve and run". It keeps the amber
   band, the loss list and the two-step guard on its plan page, and apply is a separate press after
   approval. The chat block, the Inbox pane and the run and incident pages offer it no approve or
   run control (ADR-0080 decision 4).
4. **Approved, nothing has run yet.** An approved plan with no apply started shows a band: "Approved.
   Nothing has run yet." with one button, Run now, and when the approval lapses. It shows on the
   plan page and wherever the plan's block shows. If the apply half of an "Approve and run" press
   is refused (drift, expiry, a lost connection), the approval stands and the plan shows this band
   with the refusal's reason.
5. **Where a plan that is not destructive can be run.** Wherever its block shows with the buttons
   of its state: the plan page, the chat block, the Inbox evidence pane, the agent run page and the
   incident page. This replaces SPEC §8.2's "Apply stays a second step, on the plan page".
6. **Who may press it.** Only a person who may approve the plan (ADR-0013, ADR-0100). Agents still
   cannot approve, so they cannot reach this control. Warnings that an approval must override
   (spec 081) are overridden in the same press, as on Approve.

## Consequences

- An approved plan that nobody applied is visible as such everywhere it shows, and as an Inbox
  item until it runs, is withdrawn or lapses (TASK-178).
- The UI holds one more failure path: approve succeeds and apply is refused. Decision 4 is its
  display; nothing is rolled back, because nothing ran.
- The gate, the plan records and the audit vocabulary do not change.

## References

- `docs/decisions/task-158-declutter-plan-runbook.md` (Q3, P6),
  `docs/decisions/task-158-declutter-plans-elsewhere.md` (Q1, Q2).
- ADR-0009, ADR-0013, ADR-0080, ADR-0100. Cards TASK-162, TASK-177, TASK-178.
