# Feature Specification: Workload runtime — stacks, containers, volumes and networks

**Feature Branch**: `claude/project-thread-ke5s57` (runbook OC-1: one push branch per lane)

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Backlog TASK-45. Inventory reaches below the VM: each VM's stacks,
containers, volumes and networks, with on-demand container logs and gated container actions. The
same adapter is a live-state source for Q&A. A container-runtime port and a Docker Engine API
adapter, with a fake for tests and the demo stack." Operator decisions (2026-12-11, OC-4): Docker
is reached through a read-limited socket-proxy relay on each host; and, as a rule for the whole
product, "people may not be using docker for everything. For Docker this works, for Podman maybe
not, and for bare metal not at all. Ports and adapters. But let's do it this way for a dockerized
system or when Docker is needed, used or set up."

## Context

Sources, in order of authority: the operator's OC-4 answer above; the decision record
`docs/decisions/task-96-product-ia.md`; accepted ADRs (ADR-0005 ports and adapters, ADR-0007 live
sources in place, ADR-0009 gate writes at the tool, ADR-0011, ADR-0021, ADR-0022 the operation
registry and effect classes); `docs/design/product/SPEC.md` §4, §5.5, §7.2, §14.3; the wave-1
runbook.

The problem it solves: infra-plane sees VMs but not what runs inside them. When a service misbehaves
the operator leaves the product to find its container, read its logs and restart it, and that
restart is neither planned nor audited.

**Runtime-neutral by rule (Operator).** Nothing in the core, the API, the MCP tools or the pages
assumes Docker. The core speaks of **workload runtimes**, **stacks** and **workloads**. Docker is the
first adapter, for hosts that run Docker. Podman, and bare metal (systemd units), are later
adapters of the same port; each declares what it can do, and the product shows only that.

Terms:

- **Runtime host**: a machine whose workloads infra-plane reads, named in deployment
  configuration, optionally placed on a VM the hypervisor knows. Each runtime host has exactly one
  adapter.
- **Stack**: a named group of workloads deployed together (a Compose project for Docker; later a
  pod, or a systemd target). Workloads outside any group belong to the host's "ungrouped" stack.
- **Workload**: one running unit: a container for Docker; later a systemd service.
- **Volume** and **network**: storage and networks a stack's workloads use, where the adapter can
  report them.
- **Relay**: the small read-limited proxy the operator deploys on each Docker host. It forwards
  only the Engine API calls this slice needs.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - See what runs on each host (Priority: P1)

The operator opens a VM (or a runtime host) and sees its stacks; opens a stack and sees its
workloads (name, image, state, health if reported, uptime, restart count), its volumes and its
networks, as rows. The estate tree shows stacks under their VM with each stack's top flag (a
workload that is not running). An agent can read the same through MCP tools.

**Why this priority**: inventory below the VM is the card's outcome and every later estate card
(health, coverage, dependencies, deploys) builds on it.

**Independent Test**: With the fake runtime adapter configured for one demo VM, open the VM and its
stack: every fake workload, volume and network appears with the right state.

**Acceptance Scenarios**:

1. **Given** a runtime host placed on `vm-example-01` with two stacks, **When** the operator opens
   the VM, **Then** both stacks are listed and each links to its Stack page.
2. **Given** a stack with one stopped workload, **When** the estate tree shows it, **Then** its row
   carries a "stopped" flag, and the VM row carries it as its top flag.
3. **Given** an adapter that cannot report networks, **When** the Stack page opens, **Then** the
   networks section is absent, not empty, and nothing claims there are none.
4. **Given** a runtime host is unreachable, **When** the operator opens it, **Then** its last-read
   state shows with its read time and an "unreachable" notice; nothing is invented.

---

### User Story 2 - Read a workload's logs on demand (Priority: P1)

From a stack or a workload, the operator opens the Logs tab and reads recent lines, searches them,
and follows new lines live. Lines are redacted before they reach the page, an agent, or the model.

**Why this priority**: "what is it saying" is the next question after "is it running".

**Independent Test**: With the fake adapter emitting lines, open the Logs tab: the last lines show;
a search narrows them; follow appends new lines until stopped.

**Acceptance Scenarios**:

1. **Given** a workload, **When** the Logs tab opens, **Then** the last 200 lines show, newest at
   the bottom, each with its time.
2. **Given** a search term, **When** applied, **Then** only lines containing it remain, and the
   search covers at most the last 5,000 lines (the page says so).
3. **Given** follow is on, **When** new lines arrive, **Then** they append; leaving the page or
   pressing Stop ends the stream.
4. **Given** a line that holds a secret-shaped value, **When** shown, **Then** it is redacted.

---

### User Story 3 - Restart or stop a workload through a plan (Priority: P2)

On a workload's row (and as a Stack-page header action for a single-workload stack), "Restart" and
"Stop" each **make a plan**: the operator sees what will happen, approves it, and applies it, as
with VM actions. The apply re-reads the workload first and refuses if it changed since the plan.
Every step is audited and appears on the timeline.

**Why this priority**: the write path matters but must ride the built gate; reads come first.

**Independent Test**: With the fake adapter, plan a restart, approve and apply: the fake workload
restarts, the plan shows succeeded, the audit and timeline show it.

**Acceptance Scenarios**:

1. **Given** a running workload, **When** the operator chooses Restart, **Then** a pending plan is
   created naming the host, stack and workload; nothing has restarted yet.
2. **Given** an approved plan whose workload was recreated since (different id or image), **When**
   applied, **Then** it is refused as drift.
3. **Given** an agent key, **When** the agent proposes a restart, **Then** the plan is created; the
   agent can never approve or apply it.
4. **Given** an adapter that does not declare stop, **When** a workload is shown, **Then** no Stop
   action is offered and a stop plan is refused.
5. **Given** any configured relay, **When** infra-plane is asked to do anything else (exec, create,
   remove, pull), **Then** there is no operation for it; the port has no such method.

---

### User Story 4 - Workload state in cited answers (Priority: P3)

The operator asks "is the db container on vm-example-01 running?" and gets an answer citing live
workload state, read at question time (ADR-0007).

**Independent Test**: With the fake LLM and fake runtime, ask the question: the answer cites a live
runtime chunk with its read time.

### Edge Cases

- A host is listed in configuration but its adapter kind is unknown: startup refuses with a message
  naming the host and the kinds supported.
- Two hosts with the same name: startup refuses.
- A workload in no stack: shown under the host's "ungrouped" stack.
- A stack spread over two hosts (swarm-like): shown per host; cross-host stacks are out of scope.
- A relay that answers 403 for an endpoint: the capability is treated as absent for that host and
  the page says so (not "unreachable").
- Very long log lines: cut at 4 KB with a marker.
- Follow on an adapter without streaming: the Follow control is absent.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The core MUST define a **workload-runtime port** that is runtime-neutral: list stacks,
  list workloads, list volumes, list networks, read logs (tail, since, search), follow logs, restart
  a workload, stop a workload, and `capabilities()` declaring which of these the adapter supports.
- **FR-002**: The port MUST NOT offer exec, create, remove, pull, or any other write than restart
  and stop.
- **FR-003**: A **Docker adapter** MUST implement the port over the Docker Engine HTTP API, reached
  through a configured relay URL per host (Operator, OC-4). It MUST work against any endpoint that
  speaks the Engine API, so a TLS engine socket can be configured later with no code change.
- **FR-004**: A **fake adapter** MUST implement the port for tests and the demo stack, with a control
  surface for tests (stop, change image, emit log lines, go unreachable).
- **FR-005**: Every adapter MUST pass one shared port contract suite.
- **FR-006**: Runtime hosts MUST come from deployment configuration: name, adapter kind, endpoint,
  optional placement on a VM (by vmid), optional credential reference. No host value is committed.
  Credentials come from the environment (kept in Vaultwarden), never from the repo.
- **FR-007**: A runtime inventory service MUST poll each host, keep the last good state per host with
  its read time, and report unreachable hosts without discarding their last state.
- **FR-008**: Restart and stop MUST be plan actions through the built gate (ADR-0009): plan,
  operator approval, expiry, drift check against a fresh read of the workload, apply once, audit.
  The plan's target names the host, the stack and the workload, and the VM when the host is placed
  on one.
- **FR-009**: Log lines MUST be redacted (the built redaction) before they leave the core.
- **FR-010**: The HTTP API MUST serve hosts, stacks, a stack's workloads, volumes and networks, and
  a workload's logs (page and live stream), each audited as a read; restart and stop plans go
  through the existing plan routes.
- **FR-011**: MCP read tools MUST expose the same reads (`list_runtime_hosts`, `list_stacks`,
  `get_stack`, `get_workload_logs`); the existing `plan_change` tool MUST accept the two new plan
  actions. If TASK-90's operation registry has merged, these are registry operations instead.
- **FR-012**: Workload state MUST be a live context source for cited Q&A (ADR-0007).
- **FR-013**: The web product MUST show stacks under their VM in the estate tree, a **Stack page**
  at `/estate/stacks/:stack` (route as TASK-97 settles it) with workloads, volumes and networks as
  rows and per-workload Restart and Stop actions that make a plan, and a **Logs** tab on the stack
  (lines from all its workloads, filterable by workload). The VM page's Overview lists its stacks.
- **FR-014**: Anything the adapter does not declare MUST be absent from the page, the API answer
  and the tool set, never shown as empty or zero.
- **FR-015**: The repository MUST document the Docker relay: what it allows, an example deployment
  with placeholders, and how to point a host at it. No production deploy happens in this card.

### Key Entities

- **Runtime host**: name, adapter kind, placement (vmid or none), reachable, read time, error.
- **Stack**: host, name, workload count, state summary.
- **Workload**: host, stack, id, name, image (reference and digest when known), state (`running`,
  `stopped`, `restarting`, `paused`, `exited`, `unknown`), health (`healthy`, `unhealthy`,
  `starting`, none), started at, restart count.
- **Volume**: host, name, driver, mount points by workload.
- **Network**: host, name, driver, attached workloads.
- **Log line**: time, workload, stream (stdout/stderr when known), redacted text.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: For a host with 30 workloads in 6 stacks, the operator reaches any workload's last log
  lines in at most three actions from the VM page.
- **SC-002**: Every restart and stop made through the product is a plan with an audit trail; 0 are
  writes on click.
- **SC-003**: A Stack page with 30 workloads shows within 2 seconds on the demo stack.
- **SC-004**: Swapping the Docker adapter for the fake (or a future adapter) changes no file outside
  the adapter packages and the composition root.

## Assumptions

- The relay is an off-the-shelf Docker socket proxy configured to allow only container list,
  inspect and logs, network and volume list, and container restart and stop. Its deployment on the
  operator's hosts is operator work in the deployment repository, outside this card, and needs the
  operator's go-ahead (runbook OC-4, OC-6).
- Running container actions against a real host, even in a live test, needs the operator's
  go-ahead first (OC-4). This card's tests use the fake adapter and a recorded Engine API fixture.
- Workload actions finish synchronously in the engine; the gate records them as a single step whose
  log is the action's result, not a hypervisor task log.
- The timeline (TASK-69) shows workload plans through the audit log with no new source; its summary
  words for the two new actions are added here if TASK-69 has merged, else by TASK-69.
- The Health tab, healthcheck-of-healthchecks and log-size guard are TASK-66; this card only
  reports a workload's own health state where the runtime gives one.
