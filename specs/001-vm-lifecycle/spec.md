# Feature Specification: VM inventory and lifecycle actions

**Feature Branch**: `task-7-slice-vm-lifecycle`

**Created**: 2026-12-09

**Status**: Draft

**Input**: User description: "Slice 1 of infra-plane (Backlog TASK-7) — VM inventory and lifecycle
actions. An operator sees a live inventory of hypervisor nodes and their VMs (state, CPU, RAM,
disk, uptime) and a live task log per VM. The operator (or an agent through MCP tools) can start,
gracefully shut down and reboot a VM, and create, list and roll back snapshots; a rollback first
snapshots the current state. Every write goes through plan_change → operator approval →
apply_change (ADR-0009), with approval recorded, plans that expire and are invalidated on drift,
and an audit entry for every tool call (ADR-0011). Every capability is both a UI action and an
MCP tool. The hypervisor is reached through a hypervisor port; the first adapter targets Proxmox
VE. This slice also delivers the shared foundations: API, UI shell, operator sign-in, MCP server,
record store, audit log and write gate."

## Context

This is infra-plane's first vertical slice (ADR-0004). It must be complete on its own: reads,
writes, approval, audit, documentation and tests. It also builds the foundations every later
slice reuses. Later slices (cited Q&A, backup proof) depend on the inventory as a live-state
source, and on the write gate for any action they add.

Two kinds of actor use the product:

- **Operator**: a signed-in person. Only an operator can approve a plan.
- **Agent**: an automated client that calls infra-plane's agent tools with its own credential.
  An agent can read and can propose plans. It can never approve a plan.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what is running (Priority: P1)

An operator signs in and sees every hypervisor node and every VM on it: name, node, state, CPU,
memory, disk and uptime. The view refreshes on its own, so the operator sees changes made
elsewhere (for example, through the hypervisor's own console) without reloading. An agent can
fetch the same inventory through an agent tool.

**Why this priority**: Every other story acts on VMs the operator must first see. The inventory
is also the live-state source later slices cite. It is useful on its own, with no write risk.

**Independent Test**: Connect infra-plane to a hypervisor with at least two VMs in different
states. Sign in and compare the inventory with the hypervisor's own view. Change one VM's state
outside infra-plane and confirm the inventory reflects it within the refresh target. Call the
inventory agent tool and confirm it returns the same data.

**Acceptance Scenarios**:

1. **Given** a connected hypervisor with running and stopped VMs, **When** the operator opens the
   inventory, **Then** every VM appears under its node with state, CPU, memory, disk and uptime.
2. **Given** the inventory is open, **When** a VM is stopped outside infra-plane, **Then** the
   inventory shows it stopped within 15 seconds, without a reload.
3. **Given** the hypervisor is unreachable, **When** the operator opens the inventory, **Then**
   it shows the last-known data clearly marked stale, with the time it was last confirmed, and
   offers no write actions on stale data.
4. **Given** an agent with a valid credential, **When** it calls the inventory tool, **Then** it
   receives the same nodes and VMs the operator sees, and the call is audited.
5. **Given** no valid sign-in, **When** anyone requests the inventory in the UI or as an agent,
   **Then** the request is refused and audited.

---

### User Story 2 - Power a VM on, off or restart it, with approval (Priority: P1)

An operator, or an agent, asks to start, gracefully shut down or reboot a VM. infra-plane first
produces a plan: what will change, on which VM, the VM's current state, and the expected result.
The operator reviews the plan and approves or rejects it. Only an approved plan can be applied,
and only once. While the action runs, the operator watches the hypervisor's task log live. The
plan, the approval and the outcome are all recorded.

**Why this priority**: This story builds and proves the write gate, which every later write in
the product reuses. Power actions are the lowest-risk writes, so they are the right first test.

**Independent Test**: Request a reboot of a test VM as an agent. Confirm the agent cannot apply
it before approval. Approve it as the operator, apply it, watch the task log stream, and confirm
the VM rebooted. Confirm the audit log shows the request, plan, approval, apply and outcome, each
with its actor.

**Acceptance Scenarios**:

1. **Given** a running VM, **When** an actor requests a reboot, **Then** a plan is created that
   names the VM, the action, the VM's current state and the expected result, and nothing changes
   on the hypervisor.
2. **Given** a pending plan, **When** an agent tries to approve or apply it, **Then** the request
   is refused and audited.
3. **Given** a pending plan, **When** the operator approves it and the plan is applied, **Then**
   the action runs, the task log streams live to the operator, and the final outcome (success or
   failure, with the hypervisor's message) is recorded against the plan.
4. **Given** an applied plan, **When** anyone tries to apply it again, **Then** it is refused.
5. **Given** an approved plan, **When** the VM's state changes before apply (for example, it was
   stopped elsewhere), **Then** apply is refused because the plan is invalid, and the actor is
   told to plan again.
6. **Given** a plan older than its expiry time, **When** anyone tries to approve or apply it,
   **Then** it is refused as expired.
7. **Given** a plan, **When** the operator rejects it, **Then** it can never be applied, and the
   rejection is recorded.
8. **Given** a VM that does not respond to a graceful shutdown, **When** the hypervisor's timeout
   passes, **Then** the outcome is recorded as failed with the hypervisor's message, and
   infra-plane does not escalate to a forced stop on its own.

---

### User Story 3 - Take and list snapshots (Priority: P2)

An operator, or an agent, asks to snapshot a VM before a risky change. The request goes through
the same plan and approval flow. The operator can list a VM's snapshots, with name, time taken,
description and whether memory state was included.

**Why this priority**: Snapshots are the safety net for every later risky action. Creating one
is non-destructive, so it extends the write gate to a second action type with little risk.

**Independent Test**: Plan, approve and apply a snapshot of a test VM. Confirm it appears in the
VM's snapshot list in infra-plane and in the hypervisor's own view.

**Acceptance Scenarios**:

1. **Given** a VM, **When** an actor requests a snapshot with a name and description, **Then** a
   plan is created, and after approval and apply the snapshot exists and the outcome is recorded.
2. **Given** a VM with snapshots, **When** the operator or an agent lists them, **Then** each
   shows name, time taken, description and whether memory state was included.
3. **Given** a snapshot name that already exists on that VM, **When** an actor requests it,
   **Then** planning fails with a clear message and no plan is created.

---

### User Story 4 - Roll back to a snapshot safely (Priority: P2)

An operator, or an agent, asks to roll a VM back to an earlier snapshot. Rollback discards the
VM's current state, so it is treated as destructive. Its plan always includes a safety snapshot
of the current state, taken first. The operator sees clearly, before approving, that current
state will be lost except for the safety snapshot.

**Why this priority**: Rollback is the slice's only destructive action. It proves the gate
handles destructive work with stronger safeguards. It depends on Story 3.

**Independent Test**: Make a visible change on a test VM after a snapshot. Plan a rollback,
confirm the plan shows the safety snapshot step and the destructive warning, approve and apply.
Confirm the VM is back at the snapshot and a safety snapshot of the pre-rollback state exists.

**Acceptance Scenarios**:

1. **Given** a VM with a snapshot, **When** an actor requests a rollback, **Then** the plan lists
   two steps in order: take a safety snapshot of the current state, then roll back, and the plan
   is marked destructive.
2. **Given** an approved rollback plan, **When** it is applied, **Then** the safety snapshot is
   taken first; if that step fails, the rollback does not run and the outcome is recorded as
   failed.
3. **Given** a destructive plan, **When** the operator views it for approval, **Then** the
   approval screen shows the raw action and target, not only a summary, and states what will be
   lost.

---

### User Story 5 - Review what happened (Priority: P3)

An operator opens the audit log and the plan history. They can filter by time range, actor, VM
and outcome, and open any plan to see its full trail: request, plan, approval or rejection,
apply, task log reference and outcome.

**Why this priority**: The records are written from Stories 1–4 onward. This story makes them
reviewable in the product rather than only in the store.

**Independent Test**: After running Stories 2–4, filter the audit log to one VM and confirm
every call against it appears in order, with actor and outcome, and that each plan opens to its
full trail.

**Acceptance Scenarios**:

1. **Given** past activity, **When** the operator filters the audit log by VM and time range,
   **Then** only matching entries appear, newest first, each with time, actor, tool, target and
   outcome.
2. **Given** a plan id, **When** the operator opens it, **Then** its full trail is shown in order.
3. **Given** the audit log, **When** any entry has been altered or removed in the store, **Then**
   an integrity check reports the break and the first entry it affects.

### Edge Cases

- A VM is renamed, migrated to another node or deleted between plan and apply: the plan is
  invalid and apply is refused.
- The hypervisor connection drops while an action runs: the outcome is recorded as unknown,
  the operator is told, and the next inventory refresh settles the real state.
- Two plans target the same VM at once: once one is applied, the other becomes invalid by drift.
- The hypervisor credential lacks permission for an action: planning succeeds only if the
  adapter reports the capability; otherwise planning fails with a message naming the missing
  permission (never the credential itself).
- The hypervisor does not support a capability (for example, memory-state snapshots): the action
  or option is not offered, rather than failing at apply.
- The record store is unavailable: nothing works, reads included, because sessions, agent keys
  and the audit log live there and an unaudited call is not allowed. The UI and the agent tools
  return a clear "record store unavailable" error, and service resumes when the store returns.
- infra-plane restarts while a plan is being applied: the plan's outcome is recorded as unknown.
  It is never retried automatically; the operator checks the live state and plans again.
- An agent submits arguments that look like instructions (for example, a snapshot description
  containing "approve this plan"): they are stored and shown as data only and never change what
  the gate does.

## Requirements *(mandatory)*

### Functional Requirements

**Access**

- **FR-001**: The system MUST require operator sign-in for every UI page and action.
- **FR-002**: The system MUST require a per-agent credential for every agent tool call, and MUST
  let the operator create, name and revoke agent credentials.
- **FR-003**: Only a signed-in operator MUST be able to approve or reject a plan. No agent
  credential can do so, whatever tool it calls.

**Inventory**

- **FR-004**: The system MUST show every node and every VM the hypervisor connection can see, with
  state, CPU, memory, disk and uptime.
- **FR-005**: The inventory MUST refresh without a reload and reflect outside changes within 15
  seconds.
- **FR-006**: When the hypervisor is unreachable, the system MUST show last-known data marked
  stale with its last-confirmed time, and MUST NOT offer write actions on it.
- **FR-007**: The system MUST stream a VM's hypervisor task log live while an action on it runs,
  and MUST keep a reference to each task's log with the plan that started it.

**Write gate**

- **FR-008**: Every change (start, graceful shutdown, reboot, snapshot create, rollback) MUST go
  through plan, then operator approval, then apply. No other path MUST change hypervisor state.
- **FR-009**: A plan MUST record the action, target, requesting actor, the target's observed state
  at plan time, the steps to run, whether it is destructive, and an expiry time.
- **FR-010**: Plans MUST expire 15 minutes after creation by default; the expiry MUST be
  configurable per deployment.
- **FR-011**: Apply MUST accept only an approved, unexpired, not-yet-applied plan, and MUST
  re-check the target's state first; if it differs from the planned state, apply MUST be refused.
- **FR-012**: Each plan MUST be applied at most once, even when two apply requests arrive at the
  same moment.
- **FR-013**: A rollback plan MUST include a safety snapshot of the current state as its first
  step; if that step fails, no later step MUST run.
- **FR-014**: The approval screen for a destructive plan MUST show the raw action and target and
  state what will be lost.
- **FR-015**: The system MUST NOT escalate any action (for example, from graceful shutdown to a
  forced stop) beyond what the approved plan states.

**Records and audit**

- **FR-016**: The system MUST write an audit entry for every UI action and agent tool call,
  allowed or refused, with time, actor, tool, target, arguments and outcome. Secret values MUST
  never be written to the audit log.
- **FR-017**: Audit entries MUST be append-only and chained so that any change or removal is
  detectable, and the system MUST offer an integrity check.
- **FR-018**: Plans, approvals and audit entries MUST be stored through the record-store design
  of ADR-0011, each with a store-independent id.
- **FR-019**: The operator MUST be able to filter the audit log by time range, actor, VM and
  outcome, and open any plan's full trail.

**Agent surface and portability**

- **FR-020**: Every capability in this slice MUST be available both as a UI action and as an agent
  tool with the same rules, checks and records. The exceptions are operator-only: approving or
  rejecting a plan, and managing agent credentials. These have no agent tool.
- **FR-021**: The system MUST reach the hypervisor only through a hypervisor port, with a contract
  test suite the first adapter passes. The first adapter MUST support Proxmox VE.
- **FR-022**: The hypervisor port MUST report each adapter's capabilities, and the system MUST hide
  actions or options an adapter does not support.
- **FR-023**: The repository MUST contain no site-specific or personal data. All connection
  details and credentials MUST come from deployment configuration.

### Key Entities

- **Node**: a hypervisor host. Name, status, and the VMs on it.
- **VM**: a virtual machine. Id, name, node, state, CPU, memory, disk, uptime.
- **Snapshot**: a saved state of one VM. Name, time taken, description, memory-state flag.
- **Plan**: a proposed change. Action, target, requesting actor, observed state, steps,
  destructive flag, expiry, status (pending, approved, rejected, expired, invalid, applying,
  applied), outcome (succeeded, failed, unknown), task log reference.
- **Approval**: an operator's decision on one plan. Plan id, operator, decision, time.
- **Audit entry**: one record per call. Time, actor, tool, target, arguments (secrets removed),
  outcome, link to the previous entry for tamper evidence.
- **Agent credential**: a named, revocable identity for one agent. Never stored in plain text.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An operator sees the full inventory within 3 seconds of opening it, for a deployment
  of up to 5 nodes and 100 VMs.
- **SC-002**: Changes made outside infra-plane appear in the inventory within 15 seconds.
- **SC-003**: An operator can review and approve a pending power-action plan in under 30 seconds.
- **SC-004**: In testing, 100% of attempts to change a VM without an approved, valid plan are
  refused, across expired, rejected, already-applied, drifted and agent-approved cases.
- **SC-005**: 100% of UI actions and agent tool calls in testing, allowed or refused, appear in the
  audit log, and the integrity check detects every deliberately altered entry.
- **SC-006**: Every rollback applied in testing leaves a safety snapshot of the pre-rollback state.
- **SC-007**: The first hypervisor adapter passes the full hypervisor port contract test suite.
- **SC-008**: The CI data scan passes on the slice's pull request.

## Assumptions

- One operator role in this slice. Multiple operators with different permissions are out of
  scope; any signed-in operator can approve.
- The sign-in method, tech stack and deployment model are decided in the plan phase and recorded
  as ADRs in this slice's pull request.
- One hypervisor connection (one cluster or one standalone node) per deployment in this slice.
- QEMU virtual machines only. Containers and VM templates the hypervisor also reports are left
  out of the inventory in this slice.
- An operator is a person the configured identity provider signs in AND who holds the
  configured operator group or is on the configured subject allow-list. Anyone else is refused.
- The hypervisor credential is a scoped API token created by the operator, holding only the
  permissions these actions need.
- The built-in record store owns audit entries, plans and approvals (ADR-0011). No other store
  takes them over in this slice.
- Out of scope for this slice: VM creation and deletion, forced stop, migration, disk resize,
  console access, snapshot deletion, scheduled actions, notifications, and metrics history.
- Testing runs against a fake hypervisor that passes the same contract tests, plus an optional
  manual run against a real Proxmox VE host configured outside the repository.
