# Feature Specification: Storage health: share reachability, stale mounts, capacity forecast

**Feature Branch**: `claude/project-thread-7hqide` (wave-2 runbook, lane D; wave-1 OC-1)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-43. "The operator sees share health and stale mounts, can remount through
the gate, and sees when storage will fill. Scope: NAS and network-share health, stale-mount
detection and remount (H10); storage capacity forecasting for shared storage and VM disks (H8).
New ports or adapters: a storage-appliance adapter. Open question: forecast method and horizon."

## Context

Sources, in order of authority: the operator's rules (2026-12-11: never assume one tool or vendor;
every integration is a port with pluggable adapters; **decision 3: the Storage port must allow
several adapters and several instances of one adapter**); the decision record; accepted ADRs
(ADR-0005, ADR-0007, ADR-0009, ADR-0011, ADR-0022, ADR-0027); `docs/design/product/SPEC.md` §4,
§5.5, §5.7, §6.2, §7.2, §12, §14.3; the additions proposal §3.1 (chart tokens); the wave-2 runbook
(W2-OC-1 to W2-OC-3).

**Open questions, asked once by decision card when this spec was written (W2-OC-1, W2-OC-2):**

- **Q-A. First storage adapter.** Recommended: Synology DSM web API, read-only account (the
  reference deployment's NAS is a Synology serving NFS). Until answered the build ships it.
- **Q-B. Mount probe and remount.** Recommended: a mount-probe port whose first adapter is SSH
  (read-only probe with a timeout); remount is a gated plan that runs over SSH through one narrow
  sudo rule. Until answered the build ships that.
- **Q-C. Forecast.** Recommended: least-squares line over the last 30 days of capacity samples,
  horizon 90 days. Until answered the build ships that.

**Settled here from evidence:**

- **Two ports, not one.** The NAS sees volumes, shares and capacity; only a client sees whether
  its mount is stale. So a **Storage port** (appliance side, several adapters and instances) and a
  **Mount-probe port** (client side). Neither names a vendor.
- **History is infra-plane's own.** A NAS API answers current use only, and ADR-0007 reads in
  place, so the forecast keeps its own capacity samples as records (new type `capacity-sample`),
  taken by a sampling loop (hourly by default) and kept 400 days.
- **Share is an entity.** Key `share:<instance>/<share>` (decision 3: a share names its
  instance). Route `/estate/shares/:instance/:share/:tab` (SPEC §5.7 wrote `/estate/shares/:share`
  before decision 3; the instance segment is the departure, recorded in deviations).
- **Reachability is a check.** The storage service is a check source named `storage` (kind
  `share` for client mounts and `volume` for NAS volumes), so it joins the Health report, Health
  tabs, the Check family, `check.down` and, once TASK-68 is on main, alert groups, with no new path.
- **"Storage will fill" gets a small state family** proposed here, **Capacity**: `ok`,
  `filling`, `full`, `unknown`. `full` uses the warn hue (danger is reserved for `expired` and
  `down`). It is added under the additions proposal's rules and passes the token check.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Storage instances and shares (Priority: P1)

The operator configures one or more storage instances. The estate tree shows a Shares group
(grouped by instance when there is more than one); each share has a page with Overview, Health,
Dependencies and Changes tabs; Settings lists each instance with its adapter and last report.

**Acceptance Scenarios**:

1. **Given** two instances of the fake adapter, **Then** the tree groups shares under each
   instance name, and Settings lists both with their last read time.
2. **Given** a share page, **Then** its Overview shows the instance, volume, protocols, used and
   quota (when known), the clients that mount it, and the capacity chart.
3. **Given** an instance that is unreachable, **Then** its shares keep their last state with the
   read time and a notice names the instance; none is shown as healthy.

---

### User Story 2 - Share reachability and stale mounts (Priority: P1)

For each declared client mount (host, mount point, share), the probe reports `ok`, `stale`
(the mount does not answer within the timeout), `missing` (not mounted), `read-only` (mounted
read-only when declared read-write) or `unreachable` (the probe cannot reach the host).

**Acceptance Scenarios**:

1. **Given** a stale mount, **Then** the share's check for that client is `down` with "Mount
   <path> on <host> does not answer", on the share's and the VM's Health tabs and in the Health
   report.
2. **Given** a host the probe cannot reach, **Then** the check is `silent` with the reason, never
   `up`.
3. **Given** a NAS volume whose status is degraded, **Then** the volume check is `down` and the
   share pages on that volume show it.

---

### User Story 3 - Remount through the gate (Priority: P2)

From a stale or missing mount, "Remount" makes a plan (ADR-0009). Approved, it runs the remount
through the mount-probe adapter and re-probes.

**Acceptance Scenarios**:

1. **Given** a stale mount, **When** the operator chooses Remount, **Then** a plan names host,
   mount point and share, its effect class is change, and its raw action is shown.
2. **Given** the plan approved and applied against the fake, **Then** the mount reads `ok`, the
   change is a Timeline event, and the audit chain holds the plan, approval and result.
3. **Given** an adapter without the `remount` capability, **Then** no Remount action is offered.
4. Agents may propose the plan (operation `propose_remount`) but never approve it.

---

### User Story 4 - Capacity forecast (Priority: P1)

Shares, NAS volumes and VM disks have a capacity chart with the forecast line (dashed, same
series) and the date the fit reaches 100%, when within the horizon.

**Acceptance Scenarios**:

1. **Given** 30 days of samples rising steadily, **Then** the forecast date is the fit's crossing
   of capacity, shown on the chart and the Overview.
2. **Given** fewer than 7 days of samples, **Then** the forecast says "Not enough history yet
   (n days)" and the state is `unknown`.
3. **Given** a forecast within the horizon, **Then** a `storage.will-fill` Inbox item appears under
   This week (SPEC §6.2) with Capacity: filling, its evidence body the chart, its next action
   "Open the share" (or the VM).
4. **Given** use at or over 95%, **Then** the state is `full` regardless of trend.
5. VM disks use the hypervisor's disk sizes and the metrics source's disk use (TASK-66) as their
   samples; no new port.

---

### User Story 5 - Reports, Timeline, agents (Priority: P3)

A Storage report (`/estate/reports/storage`) lists every share, volume and VM disk with use,
state and forecast. Read operations serve storage instances, shares, mounts and forecasts.
Timeline gains `storage.remount`. Storage is a live context source for cited Q&A.

### Edge Cases

- A share with no quota: its capacity is its volume's; the forecast is the volume's.
- A shrinking trend (cleanup): no forecast; state from current use.
- A sample gap (server down): the fit uses what exists; gaps are not filled.
- Two instances with a share of the same name: distinct keys by instance.
- A probe that hangs: bounded by its timeout; a hung mount is exactly the `stale` case.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The core MUST define a **Storage port** (`listVolumes`, `listShares`,
  `capabilities()`: `volumes`, `shares`, `quotas`) and a **Mount-probe port** (`listMounts(host)`,
  `remount(host, mountPoint)` when `capabilities().remount`), with shared contract suites. Several
  instances of each, from any adapter, can be configured at once.
- **FR-002**: Adapters: `storage-fake` (with control), `storage-synology` (read-only, Q-A) against
  fixture servers; `mount-fake` and `mount-ssh` (Q-B) with tests that never open a real
  connection.
- **FR-003**: Instances, probes, declared client mounts, sampling interval, retention, thresholds
  and forecast settings MUST come from a deployment file `IP_STORAGE_FILE` (or `IP_STORAGE=fake`).
  Credentials and SSH key paths come from env variables the file names (values in Vaultwarden).
- **FR-004**: A **storage service** in core MUST read instances and probes, keep last-good state per
  instance, record capacity samples, compute forecasts (Q-C) and Capacity state, and act as the
  `storage` check source for the health service.
- **FR-005**: Remount MUST be a gate action family (`storage.remount`), change effect, preview and
  re-probe, audited (ADR-0009), with operation `propose_remount`.
- **FR-006**: The entity key `share:<instance>/<share>` MUST be added to the contracts and the
  domain; the estate tree, entity tabs, Share page and Storage report MUST serve it.
- **FR-007**: The Inbox MUST gain `storage.will-fill` through the kind registry.
- **FR-008**: HTTP routes and read operations MUST serve instances, shares, a share, mounts and
  forecasts, audited as reads.
- **FR-009**: Settings MUST list storage instances (adapter, last report) and mount probes.
- **FR-010**: The Capacity state family MUST be added per the additions proposal's rules.
- **FR-011**: No adapter writes to a NAS. The only write is a remount on a client host, through
  the gate.

### Key Entities

- **Storage instance**: name, adapter kind, capabilities, last read, reachable.
- **Volume**: instance, id, name, status (`normal`, `degraded`, `crashed`, `unknown`), total, used.
- **Share**: key, instance, name, volume id, protocols, used or null, quota or null.
- **Client mount**: host, mount point, share key, expected mode (`rw`, `ro`), state, latency,
  checked at.
- **Capacity sample**: subject key (share, volume or VM disk), used bytes, total bytes, at.
- **Forecast**: subject, method, window days, slope bytes/day, fill date or null, state.

## Success Criteria _(mandatory)_

- **SC-001**: A stale mount is flagged within one probe interval (default 60 s).
- **SC-002**: The forecast date for a synthetic linear series is within 1 day of the true date.
- **SC-003**: Adding TrueNAS (or a second Synology) changes no file outside a new adapter package
  (or the deployment file) and the composition root.
- **SC-004**: The Storage report with 200 subjects shows within 2 seconds on the demo stack.

## Assumptions

- Reaching the NAS and the client hosts from the server, the read-only NAS account, the SSH key
  and the sudo rule are deployment configuration the operator supplies. No live test, and no
  remount against a real host, runs without the operator's go-ahead (W2-OC-3).
- Defaults: probe every 60 s with a 5 s timeout; sample hourly; keep 400 days; forecast window 30
  days, horizon 90 days, minimum 7 days of samples; `full` at 95%.
- Dependencies between shares and services ("reads share") are TASK-47's; this card shows the
  declared client mounts only.
