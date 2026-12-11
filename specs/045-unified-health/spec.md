# Feature Specification: Unified health view and healthcheck-of-healthchecks

**Feature Branch**: `claude/project-thread-ke5s57` (runbook OC-1)

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Backlog TASK-66. One view joins uptime checks, host and container
metrics, hypervisor state and container health. Checks that never fail, never run or are
misconfigured are flagged. Includes a log-size and disk-pressure guard. New ports or adapters: an
uptime-monitor adapter and a metrics adapter (for example Gatus and Beszel). Open question: which
monitors to support first."

## Context

Sources, in order of authority: the operator's runtime-neutral rule (2026-12-11, recorded on
TASK-45 and ADR-0026: never assume one tool; ports and adapters); the decision record; accepted ADRs
(ADR-0005, ADR-0007, ADR-0009, ADR-0022, ADR-0026); `docs/design/product/SPEC.md` §6.2, §7.1, §7.2,
§7.3; `docs/design/design-system/additions-proposal.md` §1.2 and §1.6 (the Check family); the
wave-1 runbook.

**Which monitors first (the card's open question), settled from evidence:** the reference
deployment this product is built for runs Gatus for uptime checks (grouped by host, one endpoint per service) and Beszel for
host and container metrics. So the first adapters are **Gatus** (check source) and **Beszel**
(metrics source). They are adapters of runtime-neutral ports; other monitors (Uptime Kuma,
Prometheus, healthchecks.io) are later adapters with no core change. Built sources join without a
new port: the hypervisor's VM state, the workload runtime's container health (TASK-45), and the
backup service's flags stay where they are and are shown beside the checks.

Terms:

- **Check**: one thing a monitor tests repeatedly (an HTTP endpoint, a TCP port, a container's own
  healthcheck), with its latest result and its history.
- **Check state** (the Check family, additions §1.2): `up`, `down`, `flapping`, `silent`.
- **Check source**: a monitor infra-plane reads checks from.
- **Metrics source**: a monitor infra-plane reads host and container resource use from.
- **Health finding**: a problem about the checks themselves: a check that **never fails** (no
  failure in a long window, and its conditions are trivially true or missing), a check that **never
  runs** (silent: no result for several intervals), or a check that is **misconfigured** (it
  names an entity infra-plane cannot place, or its target is malformed).
- **Guard**: a threshold rule over metrics: disk pressure on a host, and workloads without a log
  size cap.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - One health view (Priority: P1)

The operator opens the Health report and sees every check by entity, worst first: uptime checks
from the check source, container healthchecks from the runtime, VM state from the hypervisor, with
each one's state, since when, and last result. Each entity page's Health tab shows the same,
filtered to the entity.

**Independent Test**: With fake check, metrics and runtime sources, open the Health report: each
fake check appears under its entity with the right state; one down check sorts first.

**Acceptance Scenarios**:

1. **Given** a check that failed its last three runs, **When** the report opens, **Then** it shows
   `down` since the first failure, at the top.
2. **Given** a check alternating up and down within the window, **Then** it shows `flapping`.
3. **Given** a check source that is unreachable, **Then** its checks show their last state with
   their read time and a notice names the source; none is shown as up.
4. **Given** an entity's Health tab, **Then** it shows only that entity's checks and its host's
   metrics (CPU, memory, disk use) where a metrics source covers it.

---

### User Story 2 - Healthcheck-of-healthchecks (Priority: P1)

The report has a second section, "Checks that need attention": checks that never run (silent),
never fail, or are misconfigured, each with the reason in one sentence.

**Acceptance Scenarios**:

1. **Given** a check with no result for more than three of its intervals, **Then** it is `silent`
   and listed with "No result since <time>".
2. **Given** a check that has not failed in 30 days and has no conditions beyond "reachable",
   **Then** it is listed as "never fails" with the condition it lacks.
3. **Given** a check whose group and name map to no known entity, **Then** it is listed as
   "cannot be placed" with its group and name.

---

### User Story 3 - Disk-pressure and log-size guard (Priority: P2)

A host whose disk use is above the warning (80%) or critical (90%) threshold, and a workload with no
log size cap, are findings on the report and on the entity's Health tab.

**Acceptance Scenarios**:

1. **Given** a host at 92% disk use, **Then** a critical disk-pressure finding shows on the host
   and its VM.
2. **Given** a workload whose log configuration has no size cap, **Then** it is listed as
   "logs not capped", and the stack's Health tab shows it.

---

### User Story 4 - Down and silent checks reach the Inbox (Priority: P2)

A check that is `down` (and not part of an incident) is an Inbox item under "Cannot wait"; a
`silent` check is an item under "This week" (SPEC §6.2). Each item's next action opens the entity's
Health tab or the check.

---

### User Story 5 - Agents and the assistant read health (Priority: P3)

Read operations expose checks, findings and metrics with the same filters; health state is a live
context source for cited Q&A.

### Edge Cases

- A check that maps to two entities (a service on a stack on a VM): it belongs to the most specific
  entity; parents roll it up in their top flag.
- The same container health reported by Gatus and by the runtime: shown as two checks, each naming
  its source. No dedupe in this card.
- Clock skew between a monitor and infra-plane: "since" comes from the monitor's timestamps.
- A metrics source that covers a host infra-plane cannot place: listed under "cannot be placed".

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The core MUST define a runtime-neutral **check-source port** (list checks with their
  recent results and interval; `capabilities()`) and a **metrics-source port** (list hosts and, where
  declared, containers with CPU, memory, disk use and read time; `capabilities()`).
- **FR-002**: A **Gatus adapter** MUST implement the check-source port over Gatus's read API, and a
  **Beszel adapter** the metrics-source port over Beszel's read API. Each has a fake for tests and
  the demo stack, and each port has a shared contract suite.
- **FR-003**: Check and metrics sources MUST come from deployment configuration (kind, URL,
  credential env var name, placement rules). No site value is committed; credentials come from the
  environment (Vaultwarden).
- **FR-004**: Placement rules MUST map a monitor's own names to entity keys (for Gatus by default:
  group → runtime host or VM, name → stack or service), with explicit overrides in configuration.
- **FR-005**: A **health service** in core MUST join check sources, metrics sources, the workload
  runtime's container health and the hypervisor's VM state into per-entity check lists, compute
  check state (`up`, `down`, `flapping`, `silent`) by rules stated in research, and compute
  findings (never runs, never fails, misconfigured, disk pressure, logs not capped).
- **FR-006**: Unreachable sources MUST be named; their checks keep their last state with read time.
- **FR-007**: The HTTP API and read operations (ADR-0022) MUST serve the Health report, an entity's
  health, and findings, audited as reads.
- **FR-008**: The web product MUST serve the Health report at `/estate/reports/health` and a Health
  tab on each entity page in TASK-97's frame, using the Check family (added by TASK-98, or by this
  card if TASK-98 has not merged).
- **FR-009**: Down and silent checks MUST be Inbox item kinds through the Inbox's kind registry
  (TASK-98); if TASK-98 has not merged when this card is otherwise done, the lane waits for it.
- **FR-010**: Health state MUST be a live context source for cited Q&A.
- **FR-011**: This card MUST NOT write to any monitor. All adapters are read-only.

### Key Entities

- **Check**: id (source + monitor id), source, name, entity key or none, kind (`http`, `tcp`,
  `dns`, `container`, `vm`, `other`), interval, state, since, last result (time, success, duration,
  message), results in the window.
- **Metrics sample**: entity key, cpu %, memory %, disk %, read time.
- **Finding**: kind (`silent`, `never-fails`, `misconfigured`, `disk-pressure`, `logs-uncapped`),
  severity (`warning`, `critical`), entity key or none, check id or none, one-sentence reason.

## Success Criteria _(mandatory)_

- **SC-001**: Every check in the operator's configured monitors appears in the report exactly
  once, placed or listed as "cannot be placed".
- **SC-002**: A check that stops reporting is flagged silent within four of its intervals.
- **SC-003**: The Health report with 100 checks shows within 2 seconds on the demo stack.
- **SC-004**: Swapping Gatus for another monitor changes no file outside the adapter packages and
  the composition root.

## Assumptions

- Gatus and Beszel reachability from the server, their URLs and credentials are deployment
  configuration the operator supplies; no live test touches them without the operator's go-ahead.
- Alert intake, dedupe and routing are TASK-68; incidents are TASK-70. "Not in an incident" is true
  of every check until TASK-70.
- The Monitored column of the coverage matrix is TASK-46's; it reads this card's per-entity worst
  state.
- Thresholds (80% / 90% disk, 3 intervals silent, 30 days never-fails) are configuration with these
  defaults.
