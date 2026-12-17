---

number: 0131
title: One approval for a runbook run's commands, offered at the start and bounded
date: 2026-12-16
status: Accepted
tags: [gate, runbooks, hosts, approval]
---

# ADR-0131: One approval for a runbook run's commands, offered at the start and bounded

Amends decision 4 of ADR-0075 ("every command is an approved plan ... the operator approves and
applies it on its plan page") for one path: a run whose operator chose to approve its commands
once. Every other decision of ADR-0075, and ADR-0009, stands.

## Context

ADR-0075 makes each host command in a runbook a `host.command` plan that the operator approves and
applies on its plan page. In the live test of 2026-12-16 a two-command runbook took three plans on
three pages. The declutter design pass shows each command's plan inside its step (TASK-164) and,
in answer Q4 of `docs/decisions/task-158-declutter-plan-runbook.md`, offers one approval for every
command of a run: a choice made when the run starts, every command shown in full first, commands
only, never a destructive step, and a failed command stops the run. One approval that covers more
than one plan is new to the gate, so it is recorded here.

## Decision

1. **A choice at the start.** When a runbook has two or more `infra-plane-sh` command cells, its
   run start offers "Ask me at each command" (the default, today's behaviour) and "Show me the
   commands now and approve once". Choosing the second shows every command cell in full before
   anything runs: the exact text with the run's parameters substituted, the host, the account and
   the timeout, as each step's plan would show them.
2. **What is approved.** Approving records a run approval on the `runbook-run` record: who, when,
   and for each covered cell its index and the command fingerprint (ADR-0075 decision 4: the hash
   of the resolved text, host and account). The approval writes its own audit entry listing those
   fingerprints.
3. **Commands only, never destructive.** A run approval covers `host.command` plans and nothing
   else. A tool cell that produces a plan is approved at its step as before, and a destructive plan
   is never covered, whatever its kind.
4. **Each command is still its own plan.** When a covered step is reached, the gate proposes its
   `host.command` plan as today. If the plan's fingerprint equals the covered one, the gate records
   that plan's approval with `via: "runbook-run"` and the run approval's id, then applies it: two
   gate steps and two audit entries per command, as ADR-0130 decision 1. A fingerprint that does
   not match (a changed host record, account or text) is not covered: that step asks as if no run
   approval existed.
5. **The operator's own request.** A covered command runs only from the operator's request
   driving the run, as every runbook step is today (ADR-0074 decision 2). Nothing is approved or
   applied in the background, and an agent cannot start, continue or approve a run (ADR-0075
   decision 3). The approver's right to approve is checked again for each covered plan
   (ADR-0100); a refusal turns that step back into an ordinary ask.
6. **A failure stops the run.** A covered command that exits non-zero, times out or is refused
   ends the run approval. The run stops at that step and says so; the remaining commands are not
   run, and continuing asks at each command.
7. **Lapse.** A run approval lapses with its run (finished, abandoned or stopped by decision 6) and
   after the plan expiry window measured from the approval. A lapsed approval covers nothing.

## Consequences

- A two-command runbook can be approved once and finished on its page, while each command keeps
  its own plan, approval, apply and output record.
- The run approval is a new record field, a new `via` value and a new audit entry kind. The gate
  gains one check: a fingerprint match against a live run approval of the same run and operator.
- The bound is the shown text: what runs is exactly what was approved, or the step asks again.

## References

- `docs/decisions/task-158-declutter-plan-runbook.md` (Q4, P7, P8).
- ADR-0009, ADR-0074, ADR-0075, ADR-0100, ADR-0130. Cards TASK-164, TASK-165.
