# Feature Specification: Snapshot delete and the risky-action snapshot guard

**Feature Branch**: `claude/project-thread-moenit` (task TASK-64)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-64, scoped by:
- `docs/design/product/SPEC.md` §7.2 (the Snapshots tab, with safety snapshots shown apart)
  and §8.1–8.2 (the plan page; a destructive plan is approved only there, never in chat);
- `docs/design/assistant/capabilities.md`, "Hypervisor, deeper", which assigns `snapshot.delete`
  to this card;
- ADR-0009 (gated writes), ADR-0022 (the capability registry) and spec 044 (action families).

It is in lane A of wave 2.

## Operator answers

Asked once, by decision cards, on 2026-12-12. Until Evan answers, this spec follows each
card's recommended option, and this section is updated when he does.

- **Risky kinds.** `snapshot.rollback` keeps its safety snapshot. Kinds built later that
  change disks or VM config declare themselves risky; disk expansion (TASK-65) is the first.
  Shutdown, reboot, start, snapshot create, snapshot delete and backup stay unguarded.
  *(recommended; pending)*
- **Clean-up.** A schedule proposes `snapshot.delete` plans for the safety snapshots that are
  past the keep rule, and the operator approves each one, as with restore drills. Nothing is
  deleted unseen. *(recommended; pending)*

## Decisions this spec makes

- **D1. Snapshot delete on the hypervisor port.**
  - `HypervisorCapabilities.snapshots.delete` and `deleteSnapshot(ref, {name})` return a task
    ref, as the other actions do.
  - `precheck` gains `snapshot.delete`. It refuses an unknown name, a locked VM and the
    hypervisor's "current" pseudo-entry.
  - Proxmox deletes the snapshot through its API's snapshot delete call. The fake and the
    contract suite gain it as well.
- **D2. The plan kind `snapshot.delete`**, in the VM family.
  - Params: `names`, from 1 to 20 snapshot names of one VM. Each name becomes one step, in
    order.
  - `destructive: true`, which shows the plan card's destructive warning.
  - Like every destructive plan, it is approved only on the plan page and never in chat or by
    an agent key.
  - The fingerprint holds the VM's config digest and the snapshot names that exist. A name
    that has gone since planning is drift.
  - `plan_change`'s description names the action, and the MCP goldens change only there.
- **D3. The guard.**
  - Each plan action declares whether it is risky, in one table in core
    (`RISKY_ACTIONS`), which is checked by a test.
  - The gate puts a safety step in front of the steps of any risky plan. The step is
    `snapshot.create` with the name `ip-safety-<hex>`, without memory, and a description
    naming the plan id.
  - This holds whoever proposed the plan or applies it, operator or agent key.
  - Rollback becomes the guard's first user. Its steps are unchanged, apart from the
    description, which now names the plan.
  - A risky plan on a hypervisor without snapshot create is refused at plan time with "this
    change needs a safety snapshot, and the hypervisor cannot take one".
- **D4. Safety snapshots are recognisable.** A snapshot is a safety snapshot when its name
  starts with `ip-safety-`. The snapshot view gains `safety: boolean`, `planId` (read from the
  description when present) and `pastKeepRule: boolean`.
- **D5. The keep rule and clean-up.**
  - Config: `IP_SAFETY_SNAPSHOT_KEEP` (default 3) and `IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS`
    (default 30).
  - A safety snapshot is past the rule when it is not among the newest `KEEP` of its VM, or
    when it is older than `MAX_AGE_DAYS`. The newest one is never past the rule, whatever
    its age.
  - Job kind `snapshots.propose-cleanup` (effect record) proposes one `snapshot.delete` plan
    per VM, as the system actor, holding that VM's safety snapshots past the rule.
    - It skips a VM that already has a pending, approved or applying `snapshot.delete` plan.
    - It never applies.
  - Operator snapshots are never proposed for deletion.
- **D6. Snapshots tab** (VM page).
  - Two groups: "Snapshots" (the operator's) and "Safety snapshots".
  - A safety snapshot row shows its age, a link to the plan that took it, and "past the keep
    rule" where that applies.
  - Each row has "Delete", which plans `snapshot.delete` for that name and opens the plan.
  - The safety group has "Plan clean-up" when any row is past the rule. It plans one delete
    of those names.
  - Its empty state, with no schedule yet, links to Agents to add "Propose safety snapshot
    clean-up".
  - This adds no new state family. Only the built plan card and pills are used.
- **D7. Operations.** `list_snapshots` gains the D4 fields. There is no new read operation.
- **D8. ADR.** A new ADR records the risk declaration, the guard as gate policy, and
  propose-only retention. It takes the next free lane A number (0041 or later).

## User Scenarios & Testing

### User Story 1: Delete a snapshot through the gate (P1)

On the Snapshots tab, the operator picks Delete on "before-upgrade". The plan page shows the
destructive warning. The operator approves and applies, and the snapshot is gone.

### User Story 2: Risky plans are guarded by policy (P1)

A rollback plan shows a safety snapshot step first, exactly as before. A test-only risky kind
gets the same step without any code of its own.

### User Story 3: Safety snapshots do not pile up (P2)

A VM has five safety snapshots. A weekly "Propose safety snapshot clean-up" run proposes one
plan deleting the two oldest. The operator approves it, and three remain.

### Edge cases

- A snapshot deleted by hand on the hypervisor between plan and apply: drift, and the plan
  is refused.
- A snapshot that has children: the hypervisor's own refusal is reported in the step and the
  plan fails. Nothing is retried.
- An agent proposes `snapshot.delete`: the plan exists, but only an operator can approve it on
  the plan page.
- A safety snapshot whose description has no plan id (taken before this card): it is still
  safety, with no plan link.

## Requirements

- **FR-001** Port, Proxmox adapter, fake and contract suite gain snapshot delete (D1).
- **FR-002** `snapshot.delete` plan kind (D2): destructive, multi-name, drift on a missing
  name.
- **FR-003** The guard (D3), with a test showing that rollback's plan steps are unchanged.
- **FR-004** Safety snapshot fields (D4) in the view, the API and `list_snapshots`.
- **FR-005** The keep rule, config and job kind `snapshots.propose-cleanup` (D5). The
  registry's read-or-record rule holds.
- **FR-006** The Snapshots tab (D6).
- **FR-007** The ADR (D8), plus docs for the two config values and the job.

## Success Criteria

- **SC-001** With the fake hypervisor, the operator deletes a snapshot from the tab in one
  plan.
- **SC-002** Every risky action in `RISKY_ACTIONS` plans a safety step first. No other action
  does.
- **SC-003** A clean-up run on a VM with 5 safety snapshots (KEEP 3) proposes exactly one plan
  with 2 names, and a second run proposes none while that plan is open.
- **SC-004** No code path deletes a snapshot except a `snapshot.delete` plan's step.

## Assumptions

- The Proxmox adapter is proven against fixtures only. A live delete on the real hypervisor
  needs Evan's go-ahead (project rule, W2-OC-3).
- Disk expansion (TASK-65) and later config changes add themselves to `RISKY_ACTIONS` when they
  are built.
