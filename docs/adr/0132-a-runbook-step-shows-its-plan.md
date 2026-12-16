---

number: 0132
title: A runbook step shows its plan and is approved and run in place
date: 2026-12-16
status: Proposed
tags: [gate, runbooks, hosts, approval, ui]
---

# ADR-0132: A runbook step shows its plan and is approved and run in place

Amends, for one place, decision 4 of ADR-0075 ("the operator approves and applies it on its plan
page") and the list of places in decision 5 of ADR-0130. Every other decision of ADR-0074, ADR-0075,
ADR-0130 and ADR-0009 stands.

## Context

ADR-0075 makes each host command in a runbook a `host.command` plan, approved and applied on its
plan page. In the live test of 2026-12-16 a two-command runbook took three plans on three pages.
The declutter design pass decided (TASK-158, phase 1, proposal P8, accepted by the operator and
recorded in `docs/decisions/task-158-declutter-plan-runbook.md`) that a command's plan is shown in
its step: exact text, where it runs, approve, output, with no second page needed to finish a run.
ADR-0130 decision 5 lists where a plan that is not destructive can be run, and the runbook page is
not in it. This record adds it and says how the step's one press relates to the preview the step
already shows (ADR-0074 decision on previews).

## Decision

1. **The step shows its plan.** When a run stops at a step that writes (a `plan_change` cell or an
   `infra-plane-sh` command cell), the step shows its preview in place, as today's preview: for a
   command, the exact text with the run's parameters substituted, the host, the account and the
   timeout; for a tool cell, what the plan will change. Fetching a preview changes nothing.
2. **One press proposes, approves and runs a step that is not destructive.** The step's main button
   is "Approve and run". The press makes the existing calls in order: confirm the step (which
   proposes the plan, ADR-0074, ADR-0075), approve the proposed plan, apply it. The approve call is
   made only if the proposed plan matches the preview on screen: for a command, the same resolved
   text, host and account (ADR-0075's fingerprint); for a tool cell, the same action, target and
   parameters. A plan that does not match is shown in the step with its buttons and is not
   approved by that press. Each call is checked and audited as on its own: a proposal, an approval
   and an apply entry per step (ADR-0130 decision 1).
3. **Approve only, and skip.** "Approve only" proposes and approves; the step then shows ADR-0130's
   band, "Approved. Nothing has run yet.", with Run now. "Skip this step" stays.
4. **A destructive plan keeps its page.** A step whose plan is destructive is proposed by its
   confirm press as today and then links to its plan page, where the guard applies (ADR-0130
   decision 3). The step offers no approve control for it.
5. **The plan page stays reachable** from the step's fine print (plan id, version, action), and a
   plan approved or applied there finishes the step as today.
6. **Who may press it** is unchanged: an operator driving the run (ADR-0074 decision 2), with the
   right to approve the plan (ADR-0013, ADR-0100). Agents cannot reach these controls.

## Consequences

- A runbook with commands can be run start to finish on its own page, and each command still has
  its own plan, approval, apply and output record.
- The runbook page joins ADR-0130 decision 5's list of places a plan that is not destructive can
  be run.
- ADR-0131's one approval for a run builds on this: a covered step skips the press of decision 2,
  not the plan.

## References

- ADR-0009, ADR-0013, ADR-0074, ADR-0075, ADR-0100, ADR-0130, ADR-0131.
- `docs/decisions/task-158-declutter-plan-runbook.md` (P8), TASK-164, spec 153.
