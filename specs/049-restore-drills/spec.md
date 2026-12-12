# Feature Specification: Restore drills

**Feature Branch**: `claude/project-thread-moenit` (task TASK-40)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-40, scoped by:
- `docs/design/product/SPEC.md`: §6.2 (the "schedule a drill" action on the proof stale and
  unproven inbox items), §7.2 (the Backups tab), §14.2 (a schedule row on Agents);
- the additions proposal, §2: the built Restore proof and Backup flag families are used as
  they are, and this card adds no state family;
- ADR-0005 (ports and adapters), ADR-0009 (gated writes), spec 044 (action families behind
  the gate), spec 030 (restore proofs) and spec 047 (the scheduler, read or record jobs only).

It builds on TASK-38 (scheduler) and TASK-39 (backup proof). It is in lane A of wave 2.

## Operator answers

Asked once by decision cards on 2026-12-12. Until Evan answers, this spec follows the
recommended option of each card, and the section is updated with his answers.

- **Approval.** Each drill is a plan that the operator approves. A schedule proposes drills;
  it never runs one. *(recommended; pending)*
- **Isolation.** The restored VM's network links are set down before it first starts.
  *(recommended; pending)*
- **Pass criteria.** The VM boots, the guest agent answers, and every declared file check
  passes. Database and app checks come later. *(recommended; pending)*

## Context

A backup is only proven when a restore of it has been checked. TASK-39 records restore proofs
that the operator writes by hand. This card lets infra-plane perform the restore itself in a
throwaway target, check it, write the proof, and remove the target, through the write gate.

## Decisions this spec makes

- **D1. A restore-drill port, `DrillTargetPort`**, vendor- and runtime-neutral (Evan's
  standing rule). It owns throwaway targets and nothing else:
  - `capabilities()` names the backup source kinds the adapter can restore (the first is
    hypervisor VM backups) and the check kinds it supports (`boot`, `agent`, `file`).
  - `prepare(backup, opts)` restores one backup into a new throwaway target, isolated, not
    started, and returns a `DrillTarget` handle (an id inside the configured pool, and a
    label).
  - `start(target)`, `probe(target, checks, deadline)` returning one result per check, and
    `teardown(target)`.
  - `listLeftovers()` lists throwaway targets the adapter finds in its pool (for cleanup and
    the leftover inbox item).
  - The port can never touch a target outside its pool. Every operation that takes a target
    refuses an id outside the pool, and `teardown` also refuses a target that does not carry
    the drill marker (D2).
- **D2. Adapters.**
  - `drill-fake` (new package): an in-memory pool. Its fixtures cover a VM that passes, one
    whose file check fails, one that never answers on the guest agent, and a teardown that
    fails.
  - `drill-proxmox` (new package, reusing the `hypervisor-proxmox` client):
    - `prepare` restores the backup volume to a free VM id in the configured range, on the
      configured node and storage, with unique MAC addresses, without starting it. It then
      sets `link_down=1` on every network device and writes the drill marker (a tag and a
      description naming the plan) into the VM config.
    - `start` starts the VM. `probe` answers `boot` from the VM status, `agent` from the guest
      agent ping, and `file` through the guest agent's file read (existence, and an optional
      SHA-256 the adapter computes).
    - `teardown` stops the VM hard and destroys it with its disks, after checking the range and
      the marker.
  - An isolated-bridge option is not built. If Evan picks it, the adapter gains an
    `isolation` setting and this spec is updated.
- **D3. Config.**
  - `IP_DRILL=fake` gives the demo. It is refused in production.
  - `IP_DRILL=proxmox` needs `IP_DRILL_VMID_RANGE` (for example `9900-9949`), `IP_DRILL_NODE`
    and `IP_DRILL_STORAGE`. It reuses the hypervisor connection settings and their secrets,
    and it refuses a range that overlaps an existing non-drill VM at startup.
  - `IP_DRILLS_FILE` (optional, JSON) declares per-subject checks: `subject` (`vm:<vmid>`),
    `bootTimeoutSec` (default 300) and `files` (`path`, optional `sha256`). A subject without
    an entry gets the boot and agent checks only.
  - Unset: the feature is absent. The Backups tab says drills are not configured, and no job
    kind or action is offered.
- **D4. A drill is a plan, in a new action family `drill.run`** (spec 044 pattern).
  - Target: one VM subject. Params: `backupId` (default: the newest backup that is ok and,
    where verification exists, verified). The checks come from `IP_DRILLS_FILE` at plan time
    and are frozen into the plan.
  - Steps: restore (isolated), start, check, record the proof, tear down.
    - The tear-down step runs even when an earlier step failed.
    - A failed check makes the proof "failed". It does not fail the plan, which still
      records the proof and tears down.
    - A failed restore or start makes no proof and fails the plan after tear-down.
  - The fingerprint holds the backup id and whether it still exists. Drift means the backup
    was pruned.
  - `destructive` is false: the plan only creates and removes its own throwaway target.
  - It uses the existing `plan_change` and `apply_change` operations with the new action, so
    agents can propose drills but cannot apply them (approval stays the operator's).
- **D5. The proof.** A drill writes a `RestoreProof` with the author `{kind: "drill",
  planId}`, which is the additive change that spec 030 reserved:
  - `restoredTo` is the throwaway label;
  - `checks` lists each check and its result;
  - `evidence` holds the check outputs, redacted, within the existing limits.
  - The Backup flag and proof age read it like any other proof.
- **D6. Scheduling proposes, never runs.** Job kind `drill.propose` (effect record):
  - It proposes one `drill.run` plan, as the system actor, for each declared subject whose
    Backup flag is unproven or proof stale and that has no pending or applying drill plan.
  - The plan-pending inbox item already shows proposed plans. No new kind is needed for them.
  - No schedule is created for the operator. The Backups tab's drill section links to Agents
    to add one.
- **D7. Where it shows.**
  - **Backups tab** (VM pages), a Drills section:
    - the latest drill, with its outcome pill (Restore proof family), when it ran, and a link
      to its plan;
    - "Plan a drill", which opens the plan preview;
    - the declared checks for this subject, or "boot and guest agent only".
  - **Proof list**: a drill's proof shows "by drill" with a link to its plan.
  - **Inbox**: `backup.unproven` gains a second action, "Plan a drill", on VM subjects when
    drills are configured.
  - **New inbox kind `drill.leftover`** (group Now): "A drill VM was left behind:
    <label>". It appears when a tear-down failed or `listLeftovers` finds a target with no
    applying plan. The action is "Plan a drill clean-up": a `drill.cleanup` plan in the same
    family, with one tear-down step.
  - **Timeline**: drill plans appear through the existing plan source. Nothing new.
- **D8. Operations.** `list_drills` (read: drill plans and their proofs for a subject, or
  every subject) is offered to agents. Writes go through `plan_change` (D4).
- **D9. ADR.** A new ADR records the drill-target port, the pool and marker safety rules and
  the propose-only schedule. It takes the next free lane A number (0040 or later).

## User Scenarios & Testing

### User Story 1: Run a drill by hand (P1)

The operator opens a VM's Backups tab and picks "Plan a drill". The plan lists the backup,
the throwaway VM id, the network-down isolation, the checks and the tear-down. The operator
approves and applies it. Five minutes later, the plan is done, a passed proof "by drill" is
listed, and the Backup flag no longer says unproven.

### User Story 2: Drills are proposed on a schedule (P1)

The operator adds a weekly schedule for "Propose restore drills". On its run, two VMs with
stale proofs each get a drill plan, and the Inbox shows both as plans awaiting approval.

### User Story 3: A failing drill is honest and leaves nothing behind (P2)

A declared file is missing in the restored VM. The plan records a failed proof that names the
file, tears the VM down, and finishes. The `backup.restore-failed` item appears.

### Edge cases

- A tear-down fails: the plan fails, and a `drill.leftover` item appears with a clean-up plan.
- The backup is pruned between plan and apply: the apply is refused as drift.
- The pool is full: the plan is refused at plan time with "no free drill VM id".
- No guest agent in the VM: the agent check fails. File checks are reported "not run", and
  the proof is failed.
- A second drill for the same subject while one is pending: the job skips it, and a manual
  plan is still allowed.
- Something tries to tear down an id outside the range, or one without the marker: refused,
  and the attempt is audited.

## Requirements

- **FR-001** `DrillTargetPort` as D1, with `drill-fake` and `drill-proxmox` (D2).
- **FR-002** Config as D3. No secret is written to a file or the repo.
- **FR-003** The `drill.run` and `drill.cleanup` action family as D4, behind the existing gate
  (approval, expiry, claim, audit, recovery). The tear-down always runs.
- **FR-004** Drill proofs as D5. Existing proof readers accept the new author kind.
- **FR-005** Job kind `drill.propose` as D6. The registry's read-or-record rule holds.
- **FR-006** The Backups-tab Drills section, the proof-list author, the `backup.unproven` action
  and the `drill.leftover` kind (D7).
- **FR-007** `list_drills` (D8). The MCP golden gains exactly this tool, and `plan_change`'s
  description names the new actions.
- **FR-008** The ADR (D9) and `docs/restore-drills.md`, covering setup: the VM id range, node,
  storage, the declarations file, and what the adapter changes on the hypervisor.
- **FR-009** The pool and marker rules (D1) are enforced in the adapter and tested.

## Success Criteria

- **SC-001** With `IP_DRILL=fake`, a demo VM's drill goes from plan to a passed proof and a
  torn-down target in one apply.
- **SC-002** Every failure path ends with no target left in the fake pool, or with exactly one
  `drill.leftover` item.
- **SC-003** The Proxmox adapter's request sequence (restore, link down, marker, start, agent,
  file read, stop, destroy) matches recorded fixtures, and it refuses out-of-range ids.
- **SC-004** A scheduled run proposes exactly one plan per stale declared subject and never
  applies one.

## Assumptions

- The Proxmox adapter is proven against fixtures only. A live drill on the real hypervisor is
  a write, and needs Evan's go-ahead (project rule, wave-2 W2-OC-3). It is not part of this
  card.
- Service subjects, and archive backups such as file-level repositories, need another adapter.
  They become a follow-up card.
- Database and app health checks become a follow-up card (pass criteria answer).
