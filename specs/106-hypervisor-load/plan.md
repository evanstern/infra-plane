# Plan: spec 106 (TASK-107)

- **D1.** Port additions in `packages/core/src/ports/hypervisor.ts`: capabilities `load` and
  `nodeMetrics`; types `LoadSample`, `NodeResources`, `NodeMetrics` (reuse `MetricPoint`,
  `MetricTimeframe`). Contract suite cases for both, skipped when the capability is false.
- **D2.** `packages/hypervisor-proxmox/src/resources.ts` (or a new `load.ts`): `currentLoad` from
  `/cluster/resources` (type node and qemu), `nodeResources` from `/nodes/{node}/status`,
  `nodeMetrics` from node rrddata using the same point mapping as `vmMetrics`. Fixture server
  routes added.
- **D3.** `packages/hypervisor-fake`: both capabilities over the fake estate; deterministic series
  driven by the injected clock (never real time).
- **D4.** `packages/metrics-hypervisor`: `createHypervisorMetricsSource({ name, hypervisor })`;
  `listHosts` maps `currentLoad`; `listContainers` throws Unsupported. Package boundaries as for
  metrics-beszel.
- **D5.** `HostSample.entity?` in the metrics port; `packages/core/src/app/health.ts` uses it before
  `placeHost`.
- **D6.** `apps/server/src/config.ts` health source kind `hypervisor`; `health-wiring.ts` gets the
  hypervisor port in its options and builds the source; start-up check R4.
- **D7.** Core node-resources service and operations (`packages/core/src/app/operations/`), HTTP
  routes, tool-set count +2, MCP goldens regenerated.
- **D8.** Web: `ENTITY_TABS.node` gains `{ id: "resources", label: "Resources", path: "resources" }`
  after Health; route `estate.nodes.$node.resources.tsx`; the node layout loader includes the tab
  only with the capability; the chart is factored out of the VM tab if it is not already shared.
- **D9.** ADR-0090 records "the hypervisor is a metrics source; history stays on the hypervisor
  port".
