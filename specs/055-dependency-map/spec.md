# Feature Specification: Dependency map and blast radius

**Feature Branch**: `claude/project-thread-ke5s57` (runbook OC-1)

**Created**: 2026-12-12

**Status**: Draft

**Input**: User description: "Backlog TASK-47. The operator can ask what breaks if a host, share or
network goes away, and every write plan shows its blast radius. Dependency map: shared storage,
shared network namespaces, service dependencies (B3). Network topology diagram generated from
inventory (B4). Blast radius shown on plans (feeds ADR-0009 plan format)." Open question for the
spec: which dependencies are discovered and which are declared (W2-OC-1, asked by decision card
2026-12-12; this spec is written on the recommended answer, "discover infrastructure links,
declare service links", and is re-cut if the operator picks otherwise).

## Context

Sources, in order of authority: the operator's standing rules (never assume one runtime or vendor:
ADR-0026; per-service facts live behind the service catalog port: ADR-0028, Q6); the wave-2
runbook (W2-OC-1); accepted ADRs (ADR-0007 live state wins, ADR-0009 plan format, ADR-0011 record
store, ADR-0022 operation registry, ADR-0025 assist profiles, ADR-0026, ADR-0027, ADR-0028);
`docs/design/product/SPEC.md` §3 (Dependency), §5 (`/estate/map`), §7.2 (Dependencies tab), §8.1
and §8.2 (blast radius on the plan page and plan block), §14.3; `docs/design/design-system/
additions-proposal.md` §4.6 (blast radius list).

The problem it solves: infra-plane knows what runs where, but not what leans on what. Before a
reboot or a stop the operator has to remember which stacks share a volume or a network and which
services call the one going down. This slice derives those links from what the estate already
reports, lets the operator declare the links it cannot see, and puts the answer on every plan.

Terms:

- **Entity key**: the existing keys (`node:<name>`, `vm:<vmid>`, `host:<name>`, `stack:<host>/<name>`,
  `workload:<host>/<id>`, `service:<name>`). Shares (`share:<name>`) arrive with TASK-43 as one
  more dependency source.
- **Dependency**: a typed, directed edge `from` needs `to`, with a **relation** and an **origin**:
  `discovered` (read from a live source) or `declared` (from the service catalog).
- **Relations** (closed list, each with a fixed sentence for blast radius): `runs-on` (a VM on a
  node, a runtime host on a VM, a stack on a host, a workload in a stack), `mounts-volume` (two
  stacks mount the same volume), `joins-network` (two stacks join the same network), `placed-on`
  (a service on its stack, host or VM), `depends-on` (declared: a service needs another, with a
  free-text label such as "reads", "routes to", "calls").
- **Dependency source**: a core function that yields edges from one existing port (hypervisor
  inventory, workload runtime, service catalog). A later card (shares, TASK-43; IaC, TASK-48) adds a
  source without changing the graph.
- **Blast radius**: for a target and an action, the entities that need the target, directly or
  transitively, each with the relation it reached them by, the hop count, and one sentence on what
  happens to it. It ends with the count of what is not touched.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Blast radius on a plan (Priority: P1)

The operator plans a reboot of a VM. The plan page shows "Blast radius: 6", then rows: the runtime
host on the VM ("runs on, unavailable during the reboot"), each stack and workload on it, each
service placed there, and each service that declared it depends on one of those ("depends on,
loses <name> during the reboot"). The plan block in chat shows the same list, collapsed after five
rows.

**Independent Test**: With fake hypervisor, runtime and catalog, plan `vm.reboot` on VM 9001: the
plan carries a blast radius whose entities and relations match the fixture graph.

**Acceptance Scenarios**:

1. **Given** a VM with a runtime host and two stacks, **When** a reboot is planned, **Then** the
   blast radius lists the host, both stacks, their workloads and the services placed on them.
2. **Given** a service that declares `depends-on` another service on that VM, **Then** it is in the
   list at hop 2 or more, with its label.
3. **Given** a workload restart, **Then** the list holds its stack's services and their declared
   dependents, not the other stacks on the host.
4. **Given** a plan made before this feature, **Then** the plan page shows no blast radius section
   and nothing breaks.
5. **Given** a source that cannot be read (runtime unreachable), **Then** the blast radius says
   which source was missing ("Runtime host unreachable: stacks may be missing") rather than
   claiming completeness.
6. The blast radius is computed when the plan is made and stored on the plan, so what was approved
   is what was shown (ADR-0009). Approving does not recompute it.

### User Story 2 - The Dependencies tab (Priority: P1)

On a stack or a service page, a Dependencies tab lists "Needs" and "Needed by", each row an entity
link, its relation, and a Discovered or Declared tag.

**Acceptance Scenarios**:

1. **Given** two stacks that mount the same volume, **Then** each lists the other under both Needs
   and Needed by with `mounts-volume` and the volume's name.
2. **Given** a service with a declared dependency, **Then** the service lists it under Needs as
   Declared, and the other service lists it under Needed by.
3. **Given** an entity with no edges, **Then** the tab is hidden (as TASK-97 tabs are).

### User Story 3 - Declaring service links (Priority: P2)

On a service's edit form (TASK-46), the operator adds "Depends on" rows: a service and a label.
Saving writes the catalog entry through the catalog port (Akashic for the operator's setup).

**Acceptance Scenarios**:

1. **Given** a new `depends-on` row, **When** saved, **Then** the catalog entry's version increases
   and both services' Dependencies tabs show the link.
2. **Given** a row naming a service not in the catalog, **Then** it is saved and shown as
   "unknown service" (an IaC or rename may add it later), not refused.
3. **Given** a row that would make a service depend on itself, **Then** the form refuses it.

### User Story 4 - The map (Priority: P2)

`/estate/map` draws the estate as columns: nodes, VMs, runtime hosts, stacks, services. Lines join
each entity to what it runs on; shared volumes and networks and declared links are drawn as a
second, dashed kind of line. Selecting an entity highlights its blast radius for "goes away". Below
700 px the map becomes the Dependencies list of the selected entity.

**Acceptance Scenarios**:

1. **Given** the demo estate, **Then** every entity with an edge appears once, in its column.
2. **Given** a selected VM, **Then** the entities in its blast radius are highlighted and the rest
   are dimmed, and the count matches the list.
3. The map is keyboard reachable: entities are focusable in column order; Enter selects.

### User Story 5 - Asking (Priority: P2)

"What breaks if VM 9001 goes away?" in Ask or the panel calls `get_blast_radius` and answers with
the list, citing the sources read.

### Edge Cases

- A cycle in declared links (a needs b, b needs a): traversal visits each entity once.
- Very large estates: the blast radius stops at 200 entities and says so.
- A workload's stack unknown to the catalog: stacks still appear; services only from the catalog.
- No runtime configured: the graph holds nodes, VMs and services placed on VMs; volume and network
  relations are absent, and the blast radius says the runtime is not configured.

## Requirements _(mandatory)_

- **FR-001**: Core builds a dependency graph from dependency sources: hypervisor inventory
  (`runs-on` VM to node), workload runtime (`runs-on` host to VM via the runtime placement, stack to
  host, workload to stack; `mounts-volume`, `joins-network` between stacks sharing one), service
  catalog (`placed-on`; declared `depends-on`). Each edge carries its origin and, where one exists,
  the shared resource's name.
- **FR-002**: The graph is read on demand with the sources' cached state; it is never stored.
- **FR-003**: `blastRadius(target, action)` walks "needed by" edges breadth first, up to 200
  entities, returns entities with relation, hop, sentence, the untouched count and the sources that
  were missing.
- **FR-004**: Sentences come from a fixed table keyed by relation and action kind (`unavailable`
  for reboot, shutdown, restart, rollback; `stopped` for stop and shutdown without restart;
  `none` for snapshot create and backup, whose blast radius is empty with "No downtime expected").
- **FR-005**: `plan_change` computes the blast radius and stores it on the plan as the optional
  `blastRadius` field. Plans without it read as before.
- **FR-006**: The plan page and the plan block render the blast radius list (additions §4.6); the
  block collapses after five rows with "Show all <n>".
- **FR-007**: The catalog entry gains `dependsOn: [{ service, label }]` (max 20), stored by both
  catalog adapters (the Akashic fenced block and the JSON file); older entries read as empty.
- **FR-008**: Operations: `get_dependencies` (entity key: needs, needed by) and `get_blast_radius`
  (target, optional action), both `read`, agent-visible, offered when the hypervisor is configured.
- **FR-009**: HTTP: `GET /api/dependencies?entity=<key>`, `GET /api/blast-radius?entity=<key>&action=<kind>`,
  `GET /api/map` (the graph for the map, nodes and edges).
- **FR-010**: A Dependencies tab on stack and service pages registered through `entity-tabs.ts`,
  shown only when the entity has an edge.
- **FR-011**: `/estate/map` per US4, linked from Estate and the top-bar sections when available;
  views handle and an `estate.map` assist profile (ADR-0025) with suggestions "What breaks if this
  goes away?" and "What does this need?".
- **FR-012**: Runtime-neutral: nothing in core names Docker; volume and network sharing come from
  the runtime port's existing volume and network lists.
- **FR-014**: Each dependency source is switched on in config (`IP_DEPENDENCY_SOURCES`, a comma
  list of `hypervisor`, `runtime`, `catalog`; default: every source whose port is configured).
  An unknown name fails startup with a message naming `docs/dependencies.md`. Each edge shows its
  origin in the UI (Discovered or Declared), so a later `inferred` source is told apart. (Operator,
  2026-12-12: "more configuration with very good documentation to assist AI setup flows. More
  adapters, and less assumptions.")
- **FR-015**: `docs/dependencies.md` documents each source as its own section: what it reads, its
  config key, a copy-paste example, and how to verify it (the `/api/map` `missing` list and the
  map page), written so an AI setup flow can follow it step by step.
- **FR-013**: No new write to any real host. The only write is the catalog edit (record write,
  operator only, as built).

### Key Entities

Dependency, Blast radius (see Terms). No new stored record type.

## Success Criteria _(mandatory)_

- **SC-001**: Every write plan made after this feature shows its blast radius or an explicit
  "No downtime expected".
- **SC-002**: For the demo estate, the blast radius of a VM reboot lists every entity the fixture
  graph says depends on it, and nothing else.
- **SC-003**: The map and the Dependencies tab render the demo estate within 2 seconds.
- **SC-004**: A declared link saved in the edit form shows on both services' tabs after one reload.

## Assumptions

- Shares and storage appliances join through TASK-43 as another dependency source.
- Proxy-route discovery of service links ("routes to" from the reverse proxy) is a later source;
  until then such links are declared.
