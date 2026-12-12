# The dependency map and blast radius

infra-plane answers "what breaks if this goes away?". It builds a graph of what runs on what and
what leans on what, shows it on `/estate/map` and on a Dependencies tab for each stack and
service, and stores a **blast radius** on every plan so the approver sees what the change takes
with it. The design is `specs/055-dependency-map/`.

This page is written so a person or an AI setup flow can follow it step by step. Everything below
uses placeholders; replace them in deployment configuration, never in this repository. The map is
read-only: no source writes to anything, and the only write near it is the catalog edit (an
operator's record write).

## How it works, in four lines

1. Each **source** reads one thing infra-plane already reads: the hypervisor inventory, the
   workload runtime, the service catalog. Sources are listed below, one section each.
2. The graph is built on demand from those sources' cached state. It is never stored.
3. An **edge** says `from` needs `to`, with a relation (`runs-on`, `mounts-volume`, `joins-network`,
   `placed-on`, `depends-on`) and an origin: **Discovered** (read from a live source) or
   **Declared** (written by the operator in the catalog).
4. A source that cannot be read is named in the answer's `missing` list. The map and the blast
   radius say so; they never claim to be complete when they are not.

## Choosing the sources

`IP_DEPENDENCY_SOURCES` is a comma list of `hypervisor`, `runtime` and `catalog`.

| Setting                                            | Meaning                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Unset (the default)                                | Every source whose port is configured is read.                                        |
| `IP_DEPENDENCY_SOURCES=hypervisor,runtime`         | Only those two. The catalog is not read for the map, even if one is configured.       |
| `IP_DEPENDENCY_SOURCES=hypervisor,runtime,catalog` | All three. A source named here whose port is not configured is reported as `missing`. |

Rules:

- Names are lower case, separated by commas; spaces around a name are ignored.
- An unknown name refuses start-up. The message names the variable and this page, for example
  `IP_DEPENDENCY_SOURCES: unknown source "shares"; use a comma list of hypervisor, runtime, catalog (see docs/dependencies.md)`.
- A source that is switched off is not read and is not listed as missing: it is your choice, not a
  fault. A source that is switched on but fails is listed as missing.
- The hypervisor source needs the hypervisor to be configured (`IP_HYPERVISOR`, which has a default);
  the dependency service exists whenever the hypervisor does.

Later sources (shares and storage appliances, infrastructure-as-code) join as further names in this
list. They need no change to the graph.

## Source: hypervisor

- **Reads:** the hypervisor inventory that Estate already shows: nodes and VMs. Produces one edge
  per VM, `vm:<vmid>` **runs-on** `node:<name>`, origin Discovered.
- **Config key:** `hypervisor` in `IP_DEPENDENCY_SOURCES`. The inventory itself is set by
  `IP_HYPERVISOR` and its connection variables (see `docs/deploy.md`).
- **Example:**

  ```sh
  IP_DEPENDENCY_SOURCES=hypervisor
  ```

- **Verify:** sign in as an operator and open `/api/map`. `edges` holds a `runs-on` edge from each
  VM to its node and `missing` is `[]`. Open `/estate/map`: the Nodes and VMs columns are filled
  and solid lines join them. If `missing` holds `{ "source": "hypervisor", ... }`, read its
  `reason`: "has not been read yet" means wait for the first inventory refresh; "stale" means the
  hypervisor was unreachable at the last poll and the edges are the last good read.

## Source: runtime

- **Reads:** the workload runtime's hosts, stacks, workloads, volumes and networks (the data the
  stack pages show). Produces:
  - `host:<name>` **runs-on** `vm:<vmid>`, from the `vmid` field of the host in the runtime hosts
    file (omit `vmid` and the host has no VM);
  - `stack:<host>/<stack>` **runs-on** `host:<name>`, and `workload:<host>/<id>` **runs-on** its stack;
  - **mounts-volume** between two stacks on one host that mount the same volume, and
    **joins-network** between two stacks that join the same network. These run both ways and the
    edge's `via` is the volume or network name.
    All are Discovered. Nothing in this source names a particular runtime.
- **Config key:** `runtime` in `IP_DEPENDENCY_SOURCES`. The hosts come from
  `IP_RUNTIME_HOSTS_FILE` (format in `docs/runtime-relay.md`).
- **Example:**

  ```sh
  IP_RUNTIME_HOSTS_FILE=/etc/infra-plane/runtime-hosts.json
  IP_DEPENDENCY_SOURCES=hypervisor,runtime
  ```

  ```json
  [
    {
      "name": "docker-example-01",
      "kind": "docker",
      "url": "https://docker-example-01.example.internal:2376",
      "vmid": 9001
    }
  ]
  ```

- **Verify:** `/api/map` holds `runs-on` edges from stacks to the host and from the host to the VM,
  and `mounts-volume` or `joins-network` edges for stacks that share one. A stack's page then has
  a Dependencies tab. With no runtime configured, `missing` holds
  `{ "source": "runtime", "reason": "The workload runtime is not configured." }`. A host that is
  unreachable is named in the reason and its stacks may be missing from the graph.

## Source: catalog

- **Reads:** the service catalog (`docs/service-catalog.md`). Produces `service:<name>`
  **placed-on** its stack, runtime host or VM (from `placement`), and **depends-on** another
  service for each `dependsOn` row (the row's label is the edge's `via`). Both are Declared: the
  operator wrote them. This is how a link no port can see ("the proxy routes to the shop") enters
  the map.
- **Config key:** `catalog` in `IP_DEPENDENCY_SOURCES`. The catalog itself is set by `IP_CATALOG`
  (`akashic`, `file` or `fake`) and `IP_CATALOG_FILE`.
- **Declaring a link:** open a service, choose "Edit facts", and use "Add a dependency": a service
  name and a label such as `reads`, `routes to` or `calls`. A service cannot depend on itself. A
  name that is not in the catalog is kept and shown as an unknown service. In a catalog file the
  same data is the entry's `dependsOn` array (see `docs/service-catalog.md`).
- **Example:**

  ```sh
  IP_CATALOG=file
  IP_CATALOG_FILE=/etc/infra-plane/catalog.json
  IP_DEPENDENCY_SOURCES=hypervisor,runtime,catalog
  ```

  ```json
  {
    "services": [
      {
        "name": "proxy",
        "placement": { "stack": "docker-example-01/proxy" },
        "dependsOn": [{ "service": "shop", "label": "routes to" }]
      }
    ]
  }
  ```

  (A real entry also holds `purpose`, `docs`, `backup`, `notes` and `version`; see the catalog page.)

- **Verify:** `/api/map` holds a `placed-on` edge from the service to its stack and a `depends-on`
  edge with the label as `via`, origin `declared`. Both services' Dependencies tabs list the link
  after one reload. If `missing` holds `{ "source": "catalog", ... }`, the catalog could not be
  read; the reason is the catalog's own.

## Verifying the whole setup

1. Sign in as an operator. The HTTP reads below take the operator's session, not an agent key;
   agents ask through the MCP tools `get_dependencies` and `get_blast_radius`.
2. `GET /api/map` returns `{ entities, edges, missing, readAt }`. `missing` should be empty.
3. `GET /api/dependencies?entity=<key>` returns what one entity needs and what needs it.
   `GET /api/blast-radius?entity=<key>&action=<plan action>` returns the blast radius for an
   action (default: the entity goes away). Entity keys are `node:<name>`, `vm:<vmid>`,
   `host:<name>`, `stack:<host>/<stack>`, `workload:<host>/<id>` and `service:<name>`.
4. Open `/estate/map`. Select a VM: its blast radius is highlighted and listed, and its count is
   the number the plan page shows for a reboot.
5. Plan a reboot of a VM. The plan page lists its blast radius; a snapshot or a backup lists
   "No downtime expected".

## What a plan stores

When a plan is made, its blast radius is computed and stored with it, so what was approved is what
was shown. Approving does not recompute it. A plan made before this feature has none and shows no
blast radius section. If every source fails, the plan still succeeds and its blast radius is empty
and marked incomplete, with the missing sources named.

The list stops at 200 entities and says so. The sentence for each row comes from a fixed table
keyed by relation and effect (unavailable for a reboot, shutdown, restart or rollback; stopped for
a stop or shutdown; none for a snapshot, backup or start).
