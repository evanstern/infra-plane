---

number: 0116
title: Starting an agent run is a record with its own mark
date: 2026-12-13
status: Accepted
tags: [architecture, assistant, capabilities, agents]
---

# ADR-0116: Starting an agent run is a record with its own mark

## Context

ADR-0022 item 9 kept the class of starting an agent run open. The operator said "As drawn for
now" and would evaluate the run live, so the registry carried only a "starts a run" mark. SPEC
section 17, Q1 asked which effect class the operation belongs to: a record write, a change, or
its own class. The operator answered on 2026-12-13 by decision card: "Record with its own mark".

The code already reflects the answer in part. `start_investigation`
(`packages/core/src/app/operations/investigation.ts`) is declared with `effect: "record"` and
`mark: "run"`, and its comment says the four effect classes stay four. This ADR makes that the
recorded decision and says what the code does with it.

This ADR extends ADR-0022 item 9 and settles its deferral. It does not rewrite ADR-0022.

## Decision

1. **Starting an agent run is a `record`-class operation.** It writes infra-plane's own records
   (an agent run and its state), so it needs no plan. A run may be started from the assistant,
   from a page button, from an inbox item, or by a scheduled job.
2. **It carries its own mark, `starts-run`,** shown as "starts a run". The mark is the only
   difference from an ordinary record write. The mark is what tells the operator that a run
   starts, which a record write alone does not say.
3. **It gets one confirm card in chat,** like any `record` operation (SPEC 11.8). The card is the
   record preview with the run's subject, and its state reads "starts a run".
4. **The run reaches infra-plane only through its agent key's tools.** An agent that changes an
   external system still does so through a plan that the operator approves (ADR-0009). Starting
   a run does not, by itself, change anything outside infra-plane.
5. **Scheduled jobs may start runs,** because the class is `record`. The job registry admits
   only `read` and `record` kinds (`packages/core/src/app/scheduler/jobs.ts`), so a job that
   starts a run is within its rule. This ADR adds no job kind.
6. **Audit is the code's existing behaviour, and this ADR does not change it.** An operation's
   audit kind comes from its effect (`auditKindOfEffect` in
   `packages/core/src/app/operations/invoke.ts`, spec 101 D1): `read` and `ui` are audited as
   `read`, and `record` and `change` are audited as `change`. So a run started by
   `start_investigation` or `runbook_start_run` is audited with kind `change`. Each call writes
   an intent entry (outcome `allowed`) before it runs, then one outcome entry (`succeeded`,
   `refused` or `failed`). The outcome entry's target is the subject and the run id for
   `start_investigation`, and the runbook id and run id for `runbook_start_run`.
7. **No Undo.** A starting run has no inverse, so its confirmation offers no Undo. The run is
   reviewed on its run page.
8. **An agent key still cannot start a run.** `start_investigation` is operator-only, and the
   investigator's key is not offered it (`investigation.ts`, `tool-sets.ts`). Making the class
   `record` does not change who may start a run.

### Alternatives considered

- **Make it a `change`, with a plan per run.** Rejected. Scheduled agents would need a plan for
  every run, which is impractical, and a run cannot write to infra-plane's records without a plan
  anyway. The plan would add a step and no decision the operator can make from it.
- **A fifth effect class.** Rejected. The behaviour is the same as `record` plus a mark, and a
  fifth class adds code and a new row in every table that lists the classes. ADR-0022 keeps four.

## Consequences

- ADR-0022's four effect classes stay four. The registry, the confirmation and the audit path
  need no new class; the `starts-run` mark is a presentation fact of the operation.
- `start_investigation` and `runbook_start_run` keep their current code. The comment in
  `investigation.ts` now cites this ADR in place of "Q1 is open".
- The audit log records a run start as kind `change`. A reader who wants to find run starts
  filters by tool name (`start_investigation`, `runbook_start_run`), not by kind.
- A scheduled job that starts a run is allowed by class. It still needs its own kind, its own
  review and an operator's decision to schedule it.
- The SPEC effect table (section 11.7) and section 17, Q1 record the answer.

## References

- ADR-0009 (gate writes at the tool), ADR-0013 (operators sign in; agents use revocable keys),
  ADR-0022 (one capability registry with four effect classes; item 9 is extended here).
- `docs/design/product/SPEC.md` section 11.7 (effect classes and marks), section 17 (Q1).
- `packages/core/src/app/operations/investigation.ts` (`start_investigation`),
  `packages/core/src/app/operations/runbooks.ts` (`runbook_start_run`),
  `packages/core/src/app/operations/invoke.ts` (audit kind of an effect),
  `packages/core/src/app/scheduler/jobs.ts` (read or record jobs only).
