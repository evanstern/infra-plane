---

number: 0041
title: Risky-action snapshot guard and propose-only retention
date: 2026-12-12
status: Accepted
tags: [architecture, gate, safety, snapshots]
---

# ADR-0041: Risky-action snapshot guard and propose-only retention

## Context

A rollback has always taken a safety snapshot first, but the step was written inside the rollback
case of the write gate (ADR-0009). Disk expansion (TASK-65) and later changes to a VM's disks or
configuration need the same protection, and a rule that lives in each action's own code is a rule
that the next action can forget. Safety snapshots also pile up: nothing removed them, and the port
could not delete a snapshot at all.

Spec 050 (TASK-64) adds snapshot delete and moves the safety step out of rollback. Two answers are
settled for now (spec 050, "Operator answers"): rollback keeps its safety snapshot and later kinds
that change disks or VM configuration declare themselves risky, and a schedule only proposes
clean-up plans that the operator approves.

## Decision

1. **Risk is declared in one table.** `RISKY_ACTIONS` in the core is a record over every plan
   action that says whether it is risky. The type refuses a table that leaves an action out, and a
   test pins which actions are risky. Only `snapshot.rollback` is risky today. A new action that
   changes disks or VM configuration sets its own entry to true when it is built.
2. **The guard is gate policy, not action code.** `planChange` applies one guard after the
   action's family has built its steps. For a risky action it prepends a `snapshot.create` step
   named `ip-safety-<8 hex>`, without memory, with the description `infra-plane safety snapshot
   before plan <plan id>`, and prechecks it like any other step. It holds whoever proposed the
   plan and whoever applies it, operator or agent key. A family does not know about it.
3. **Refuse what cannot be guarded.** A risky plan is refused at plan time, with `unsupported`,
   when the hypervisor cannot take a snapshot, and when the target is not a VM (a workload or a
   drill target), until such a target can be snapshotted.
4. **Snapshot delete is a plan kind.** `snapshot.delete` takes 1 to 20 snapshot names of one VM,
   one step each, is destructive, and so is approved on the plan page only. Its fingerprint holds
   whether every name exists, so a name that has gone by apply time is drift. It is not risky:
   a deleted snapshot is exactly what the plan says it loses.
5. **A safety snapshot is recognised by its name.** A name that starts with `ip-safety-` is a
   safety snapshot. The view adds `safety`, `planId` (read from the description) and
   `pastKeepRule`. Snapshots the operator takes are never safety snapshots and are never proposed
   for deletion.
6. **Retention is propose-only.** `IP_SAFETY_SNAPSHOT_KEEP` (default 3) and
   `IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS` (default 30) define the keep rule: a safety snapshot is past
   it when it is not among the newest `KEEP` of its VM, or is older than `MAX_AGE_DAYS`. The
   newest is never past the rule. The job kind `snapshots.propose-cleanup` (effect `record`)
   proposes one `snapshot.delete` plan per VM as the system actor, skips a VM that already has
   one open, and never applies it. No code path deletes a snapshot except a `snapshot.delete`
   plan's step.

## Consequences

- Rollback's steps are what they were, except that the safety step's description now names the
  plan. A reader of the plan page sees the same first step on every risky plan.
- A risky action costs one snapshot and its time. On a VM whose storage cannot snapshot, the plan
  is refused, not run unguarded.
- The retention rule never deletes by itself, so a stale safety snapshot costs space until the
  operator approves a plan. The newest safety snapshot of a VM always survives the rule.
- Safety snapshots taken before this decision carry the old description, which still names the
  plan; ones with no plan id show without a link.
- The Proxmox delete is proven against fixtures only. A live delete on a real hypervisor needs
  the operator's go-ahead.

## References

- ADR-0009 (gated writes), ADR-0022 (the capability registry), ADR-0040 (propose-only drills, the
  pattern for the job).
- `specs/050-snapshot-guard/spec.md`; `docs/deploy.md`, "Safety snapshots".
