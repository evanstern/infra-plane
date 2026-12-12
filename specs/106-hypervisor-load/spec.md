# Spec 106: Load from the hypervisor (TASK-107)

**Status:** ready (built on the recommended option of the TASK-107 decision card; amended if Evan
picks another) · **Task:** TASK-107 · **ADR:** ADR-0090

## Why

Host load in the health view comes only from Beszel (`packages/metrics-beszel`, spec 045), which
needs an agent on every host. The hypervisor already knows CPU, memory and disk use for every node
and VM, and keeps history. TASK-65 (spec 062) reads VM history (`vmMetrics`, VM Resources tab);
nodes have no history view and the hypervisor is not a health metrics source.

## User stories

1. **Load without an agent (P1).** An operator adds a health source of kind `hypervisor` to the
   health sources file. The health view and each node and VM Health tab show CPU, memory and disk
   use read from the configured hypervisor, with no Beszel. Beszel can stay configured beside it.
2. **Node history (P1).** A node page gets a Resources tab: allocation (cores, memory, root disk)
   and CPU, memory and network history over hour, day and week, the same charts as the VM tab.
3. **Unsupported is quiet (P2).** A hypervisor adapter without the capabilities shows no Resources
   tab on nodes, and a `hypervisor` health source on it fails start-up with an error naming the doc.

## Requirements

- **R1. Hypervisor port, `load` capability.** Optional `currentLoad(deadline)` returns one sample
  per node and per VM: `{ entity: "node:<name>" | "vm:<id>", name, status, cpuPct, memPct,
  diskPct, at }` (percent 0 to 100 or null). Proxmox reads `GET /cluster/resources` once (cpu,
  maxcpu, mem, maxmem, disk, maxdisk; disk for a VM is null when Proxmox reports 0 for a running
  VM without a guest agent). Fake serves its fake estate.
- **R2. Hypervisor port, `nodeMetrics` capability.** Optional `nodeResources(node)` (cores,
  sockets, memory total, root disk total and used, uptime) and `nodeMetrics(node, timeframe)`
  returning the same `MetricPoint` series as `vmMetrics` (`GET /nodes/{node}/status`,
  `GET /nodes/{node}/rrddata?timeframe=&cf=AVERAGE`). NotFound for an unknown node.
- **R3. Metrics source adapter.** New package `metrics-hypervisor`: a `MetricsSourcePort` over any
  `HypervisorPort` with `load`; kind `hypervisor`; no containers. `HostSample` gains optional
  `entity`; when set, the health service places the sample on that entity and skips the placement
  rules. Other sources are unchanged.
- **R4. Config.** Health sources file entry `{ "kind": "hypervisor", "name": "<name>" }`, no URL or
  credentials: it reads through the hypervisor the app already has (`IP_HYPERVISOR`). Thresholds
  and poll interval as for other sources. Refused at start-up when no hypervisor is configured or it
  lacks `load`.
- **R5. Core, HTTP, operations.** `get_node_resources` and `get_node_metrics` (read, default tool
  set), HTTP routes beside the VM ones, error codes reused from spec 062 (`not-found`,
  `unsupported`). Node history has no right-sizing hints.
- **R6. Web.** Node Resources tab after Health (entity-tabs node list), shown only when the
  hypervisor reports `nodeMetrics`; reuses the VM Resources tab's chart and timeframe controls.
- **R7. Demo.** The demo turns on a `hypervisor` health source next to the fake Beszel, and the
  fake hypervisor serves node history.
- **R8. Docs.** `docs/health-sources.md` section for kind `hypervisor` (config, the Proxmox token
  rights `Sys.Audit` and `VM.Audit`, example, verify); `docs/hypervisor-proxmox.md` (or the
  existing Proxmox doc) lists the two new reads.

## Success criteria

- **SC1.** Proxmox adapter tests against the PVE fixture server: `currentLoad` and node history
  map every field; a VM with disk 0 and no agent reads null.
- **SC2.** A health service test with a `hypervisor` source places samples on `node:` and `vm:`
  entities without placement rules.
- **SC3.** The demo node page shows a Resources tab with a week of history within 2 seconds (e2e).
- **SC4.** Start-up refuses a `hypervisor` source with no hypervisor, naming the doc page.

## Out of scope

Container load from the hypervisor, LXC guests, storage pool capacity (TASK-108), node
right-sizing, and month or year timeframes.
