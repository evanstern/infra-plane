---

number: 0040
title: Restore-drill target port
date: 2026-12-12
status: Accepted
tags: [architecture, ports, backup, restore, safety]
---

# ADR-0040: Restore-drill target port

## Context

A backup is only proven when a restore of it has been checked. Spec 030 records restore proofs
that the operator writes by hand. Spec 049 (TASK-40) lets infra-plane perform the restore itself in
a throwaway target, check it, write the proof, and remove the target.

A drill creates and destroys VMs, so the main risk is a drill that touches something that is not
a drill. ADR-0005 requires a port for every external system, ADR-0009 gates every write at the
tool, and ADR-0002 keeps site data out of the repository. ADR-0029 sets the pattern for a neutral
port, a fake adapter for the demo and a real adapter proven against fixtures.

Three answers are settled for now (spec 049, "Operator answers"): each drill is a plan the
operator approves, the restored target's network links are down before it first starts, and a
drill passes when the target boots, the guest agent answers and every declared file check passes.

## Decision

1. **A `DrillTargetPort`, neutral about vendor and runtime.** It owns throwaway targets and
   nothing else: `capabilities()` (the backup source kinds it can restore and the check kinds it
   supports), `prepare(backup, opts)`, `start(target)`, `probe(target, checks, deadline)`,
   `teardown(target)` and `listLeftovers()`. It has no operation on any other object.
2. **The pool.** An adapter is configured with a pool, for Proxmox a VM id range. Every operation
   that takes a target refuses an id outside the pool (`PortError` `Forbidden`) before it sends a
   request. A full pool is `Conflict`. A pool that overlaps an existing VM without the marker is
   reported at start-up and refuses to start the drill feature.
3. **The marker.** Every target carries a marker written by `prepare`: the tag
   `infra-plane-drill` and a description naming the plan. `teardown` refuses a target that does
   not carry the marker, even inside the pool, and `listLeftovers` lists only marked targets. A
   target already gone is not a teardown error.
4. **Isolation.** `prepare` restores without starting, with fresh MAC addresses, then sets every
   network device's link down, then writes the marker. If a step after the restore fails, the
   adapter removes the half-made target it just created. `start` refuses a target whose links are
   not all down, so the isolation does not rest on `prepare` alone.
5. **Checks are results, not errors.** `probe` returns one result per check: `passed`, `failed` or
   `not-run` (an earlier failure made it impossible, such as no guest agent). A deadline cuts a
   check short as `failed`. Details never carry file content or a credential. A file checksum is
   computed by the adapter from the guest agent's file read.
6. **A schedule only proposes drills.** The job that finds stale proofs proposes a `drill.run` plan
   as the system actor and never applies it. Approval stays the operator's, through the existing
   gate (ADR-0009). Agents can propose a drill, and cannot apply one.
7. **Adapters.** `drill-fake` is an in-memory pool with four fixtures (a drill that passes, a
   missing file, a silent guest agent, a failed teardown) and is refused in production.
   `drill-proxmox` reuses the `hypervisor-proxmox` client and is proven against a stateful stand-in
   for the Proxmox API that records the request sequence. A live drill against a real hypervisor
   needs the operator's go-ahead.
8. **Configuration.** `IP_DRILL` (`fake` or `proxmox`), `IP_DRILL_VMID_RANGE`, `IP_DRILL_NODE`,
   `IP_DRILL_STORAGE` and `IP_DRILLS_FILE` (declared checks per VM). Unset: the feature is absent.

## Consequences

- A mistake in a plan, in the schedule or in an agent cannot reach a VM outside the range, or a VM
  inside it that is not a drill. The limit is in the adapter, not in the caller.
- The operator must reserve a VM id range that holds no other VM. The adapter will not take an id
  that is in use.
- Isolation is a link-down flag on each network device. A guest that is not isolated by its
  hypervisor (a device the hypervisor cannot mark) is out of scope; an isolated bridge is a later
  option and would add an `isolation` setting by a new decision.
- Only VM backups restored by a hypervisor are covered. Service subjects and file-level archives
  need another adapter, and database or app health checks need another check kind.
- The client of the Proxmox adapter gains a `delete` call, which the destroy step uses.

## References

- ADR-0002 (no site data), ADR-0005 (ports and adapters), ADR-0009 (gated writes), ADR-0029 (the
  pattern).
- `specs/049-restore-drills/spec.md`; `docs/restore-drills.md`.
