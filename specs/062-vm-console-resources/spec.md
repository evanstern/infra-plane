# Feature Specification: VM console and resource views

**Feature Branch**: `claude/project-thread-7hqide` (wave-2 runbook, lane D; wave-1 OC-1)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-65. "A VM page has an in-app console and shows resource use against
allocation, with right-sizing hints. Scope: web console (C3); resource views and right-sizing
hints (C4); disk expansion through the gate (C5); GPU passthrough status and transcode load (C8).
Open question: whether console access works with API-token auth on current Proxmox."

## Context

Sources, in order of authority: the operator's runtime-neutral rule (ports and adapters, no single
vendor); the decision record; accepted ADRs (ADR-0005, ADR-0007, ADR-0009, ADR-0013, ADR-0022,
ADR-0027); `docs/design/product/SPEC.md` §7.2 (VM page: Resources tab; console as a header
action at full size; disk expansion as an action that makes a plan), §14.3, §11.11 (chart block);
additions proposal §3.1 (chart tokens); the wave-2 runbook (W2-OC-1 to W2-OC-4); the standing
rule that every write to the real Proxmox host needs the operator's go-ahead.

**The card's open question, from evidence.** Proxmox forum threads (2022 to 2025) report that the
console websocket (`vncwebsocket`, and `termproxy` for shells) answers 401 with API-token auth,
while ticket (password) login works; no staff answer contradicts this. So the console cannot be
assumed to work with the existing token. Asked of the operator:

- **Q-A. Console sign-in.** Answered by the operator 2026-12-12: a separate console-only Proxmox user (VM.Console on the
  VMs) whose password lives in Vaultwarden; the server logs in for a ticket per session and
  proxies the websocket, behind a hypervisor capability.
- **Q-B. Transcode load.** Answered by the operator 2026-12-12: a media-server port with an Emby adapter (the reference
  deployment's media server); GPU passthrough status from the VM's hypervisor config. Until
  answered the build ships that.

**Settled here:**

- **Hypervisor port gains optional reads and two capability-gated actions** (assistant design note
  on the card: metrics, storage and task history on the hypervisor port): `vmResources` (allocation:
  cores, sockets, memory, balloon, disks with size and bus, passthrough devices), `vmMetrics`
  (history: CPU, memory, disk and network over a timeframe), `resizeDisk` (grow only) and
  `openConsole` (a console session). Each is declared in `capabilities()`; a missing capability
  hides the feature.
- **Console is an operator session, not a plan.** It grants interactive control of the VM, so it is
  operator-only (never an agent tool), confirmed with one click that names the VM, audited at open
  and close (duration), limited to one session per VM per operator, closed after 15 min idle, and
  never recorded. It is a write-class action for the audit log ("console.open").
- **Disk expansion is a plan** (ADR-0009): `vm.disk.grow { vmid, disk, newSizeGiB }`, change effect,
  preview current → new size, refuses shrink and sizes above a configured ceiling, notes that the
  guest filesystem is not grown. Applying it against the real host needs the operator's go-ahead
  like every Proxmox write.
- **Right-sizing hints are computed in core** from 7 days of `vmMetrics`: CPU p95 against cores,
  memory p95 against allocation, disk use against size (TASK-43's forecast where present).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Resources tab (Priority: P1)

The VM page gains a Resources tab: allocation (cores, memory, disks, passthrough devices) and use
over time (CPU, memory, disk IO, network) for the last hour, day or week, as charts.

**Acceptance Scenarios**:

1. **Given** the fake hypervisor, **Then** the tab shows allocation and four charts for the chosen
   timeframe, each with its unit and read time.
2. **Given** a hypervisor without the `metrics` capability, **Then** the tab shows allocation only
   and says history is not available from this hypervisor.

---

### User Story 2 - Right-sizing hints (Priority: P2)

The Resources tab lists hints, each one sentence with its evidence: "CPU p95 was 6% of 8 cores over
7 days: 2 cores would do", "Memory p95 was 94% of 4 GiB: consider 6 GiB", "Disk 91% full".

**Acceptance Scenarios**:

1. **Given** a VM with CPU p95 under 25% of its cores over 7 days and at least 4 cores, **Then** an
   over-allocated CPU hint proposes the smallest core count keeping p95 under 60%.
2. **Given** memory p95 over 90%, **Then** an under-allocated memory hint.
3. **Given** fewer than 3 days of history, **Then** no hint and a line saying why.
4. Hints are advice only; none makes a plan except disk growth (US4).

---

### User Story 3 - Console (Priority: P1)

"Console" in the VM header opens the console at full size (noVNC in the page). The server opens
the hypervisor console session and proxies the websocket; the browser never sees a hypervisor
credential or address.

**Acceptance Scenarios**:

1. **Given** the operator presses Console and confirms, **Then** a console connects to the fake
   console server and the audit log has `console.open` with the VM.
2. **Given** the session closes (by the operator, idle timeout or the VM stopping), **Then** the
   audit log has `console.close` with the duration.
3. **Given** an agent key or the assistant, **Then** no console operation exists for it.
4. **Given** a hypervisor without the `console` capability, **Then** no Console action is shown.

---

### User Story 4 - Disk expansion through the gate (Priority: P2)

From a disk row (or a "Disk nearly full" hint), "Grow disk" makes a plan.

**Acceptance Scenarios**:

1. **Given** a disk of 32 GiB, **When** the operator asks for 48 GiB, **Then** a plan shows
   32 → 48 GiB, the raw action, and the note about the guest filesystem.
2. **Given** a smaller size, **Then** it is refused before a plan (`vm.disk_shrink`).
3. **Given** the plan approved and applied against the fake, **Then** the disk reads 48 GiB, the
   Timeline has the change, and the audit chain holds plan, approval and result.

---

### User Story 5 - GPU passthrough and transcode load (Priority: P3)

The Resources tab shows passthrough devices (from the VM config) and, where a media server is
configured on that VM or a stack on it, current transcodes (count, hardware or software, codec).

**Acceptance Scenarios**:

1. **Given** a VM with a passed-through GPU, **Then** it shows the device and "passed through".
2. **Given** a media server with two transcodes, one in software, **Then** both show and the
   software one is marked "software (GPU not used)".

### Edge Cases

- A stopped VM: allocation and history show; Console is disabled with "VM is stopped".
- The console user's ticket fails: the console says "Could not open a console" with the
  hypervisor's error code, no credential in it.
- Disk on storage that cannot grow (the hypervisor's precheck refuses): the plan is refused with the
  reason.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The hypervisor port MUST gain `vmResources`, `vmMetrics(timeframe)`,
  `resizeDisk(disk, newSize)` and `openConsole` behind capabilities `resources`, `metrics`,
  `resizeDisk`, `console`; the contract suite covers each; the fake implements all; the Proxmox
  adapter implements all against fixtures (`/qemu/{id}/config`, `/rrddata`, `PUT /resize`,
  `POST /vncproxy` + `vncwebsocket`).
- **FR-002**: Console sign-in per Q-A: a console credential (user and password env variable names)
  separate from the API token, read once; tickets are never stored or logged.
- **FR-003**: A **media-server port** (`listTranscodes`) with a fake and the operator's pick (Q-B;
  Emby until answered), configured per instance and placed on an entity.
- **FR-004**: Core: resource views, right-sizing rules (R3), the gate family `vm.disk.grow`, the
  console session service (one per VM per operator, idle timeout, audit).
- **FR-005**: HTTP: resources, metrics, hints; `GET /api/console/:vmid` websocket upgrade (session
  cookie, CSRF-safe origin check, operator only); disk growth through the plans API.
- **FR-006**: Operations: `get_vm_resources`, `get_vm_metrics`, `get_rightsizing_hints` (read),
  `propose_disk_grow` (plan only). No console operation.
- **FR-007**: Web: Resources tab (entity tabs registration), charts with chart tokens, hints,
  passthrough and transcodes, Console header action with a full-size console view, Grow disk.
- **FR-008**: Nothing in this card runs against the real Proxmox host or media server without the
  operator's go-ahead.

### Key Entities

- **VmResources**: cores, sockets, memoryMiB, balloonMiB, disks `{ id, sizeGiB, storage, bus }`,
  devices `{ id, kind: gpu|usb|other, name }`.
- **MetricSeries**: timeframe, points `{ at, cpuPct, memPct, diskReadBps, diskWriteBps, netInBps,
  netOutBps }`.
- **Hint**: kind (`cpu-over`, `mem-under`, `disk-full`), severity, sentence, evidence, proposal.
- **ConsoleSession**: id, vmid, operator, opened, closed, reason.
- **Transcode**: server, client, codec, hardware.

## Success Criteria _(mandatory)_

- **SC-001**: The Resources tab with a week of history shows within 2 seconds on the demo.
- **SC-002**: No hypervisor credential, ticket or address reaches the browser (checked by a test of
  every console response and frame header).
- **SC-003**: A hypervisor adapter without the new capabilities still passes the contract suite and
  the VM page works without the new parts.

## Assumptions

- The console-only Proxmox user and its rights are set up by the operator; no live console session
  or disk resize against the real host runs without the operator's go-ahead (W2-OC-3).
- The guest filesystem is grown by the operator inside the VM; a later card may automate it.
