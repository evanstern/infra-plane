# Research: Dependency map and blast radius (spec 055)

## R1. Discovered or declared (open question, W2-OC-1)

- **Decision (recommended, card pending)**: discover infrastructure links from the ports that
  already report them (hypervisor: VM on node; runtime: host on VM via the runtime host's
  configured VM, stack on host, workload in stack, shared volumes and networks); declare
  service-to-service links in the service catalog (`dependsOn`), which for the operator lives in
  Akashic (ADR-0028, Q6).
- **Rationale**: discovered links are exact and stay current (ADR-0007, live state wins). The one
  thing no port can see is which service calls which; the catalog already holds the operator's
  facts per service, so the link goes there and needs no new store.
- **Alternatives**: infer service links from proxy routes and env URLs (guesses need a correction
  path; kept as a later dependency source); declare everything (exact but all by hand).

## R2. Where the graph lives

- **Decision**: a core `DependencyService` composing a list of `DependencySource` functions, each
  reading one existing port service (inventory, runtime inventory, catalog). No new port, no
  adapter, no stored record. Sources run in parallel; a failed source is reported in `missing`.
- **Rationale**: every input already has a port and an adapter; a new port would wrap them twice.
  A later card adds a source (shares in TASK-43, IaC in TASK-48) by appending to the list.

## R3. Blast radius on the plan (ADR-0009)

- **Decision**: computed in `plan_change` (both VM and workload plans) after the gate's plan step
  and stored on the plan record as optional `blastRadius`. The gate itself is unchanged: blast
  radius is evidence for the approver, not a precondition. Approval does not recompute it.
- **Rationale**: ADR-0009 says the operator approves what the plan shows; a radius computed at
  read time could differ from the one approved. Optional keeps old records valid; no ADR change is
  needed because ADR-0009's plan format is extended, not altered.
- **Failure**: if the graph cannot be built (all sources fail) the plan still succeeds with
  `blastRadius: { complete: false, missing: [...] , entities: [] }`.

## R4. Sentences

A fixed table keyed by relation and action effect (`unavailable`, `stopped`, `none`). Examples:
`runs-on` + `unavailable` → "Unavailable while <target> restarts."; `mounts-volume` + `stopped` →
"Shares volume <v>; writes from <target> stop."; `depends-on` + `unavailable` → "<label> <target>;
loses it while it restarts." Effect per action: `vm.reboot`, `vm.shutdown`, `snapshot.rollback`,
`workload.restart` → `unavailable` (shutdown → `stopped`); `workload.stop` → `stopped`;
`snapshot.create`, `vm.backup`, `vm.start` → `none` (empty list, "No downtime expected").

## R5. Map layout

- **Decision**: no graph-layout dependency. Five fixed columns (node, VM, runtime host, stack,
  service), rows sorted by parent then name, SVG lines between row anchors; solid for `runs-on` and
  `placed-on`, dashed for `mounts-volume`, `joins-network`, `depends-on`. Tokens only from the
  design system.
- **Rationale**: the estate is a tree plus a few cross links; columns read clearly and need no
  library. TASK-80 (knowledge graph) may bring a force layout later.

## R6. Catalog field

`dependsOn: Array<{ service: string; label: string }>` (label 1 to 40 chars, max 20 rows). The
Akashic adapter writes it inside the existing fenced block; the file adapter in the JSON entry.
Contract suite gains a round-trip case. Unknown services are kept (US3).
