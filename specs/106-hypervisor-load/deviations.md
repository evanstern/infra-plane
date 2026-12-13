# Deviations: spec 106 (TASK-107)

- **D1. R4 start-up check lives in the health wiring.** `IP_HYPERVISOR` is always set (`proxmox` or
  `fake`), so the config cannot tell "no hypervisor". `buildHealth` throws, naming
  `docs/health-sources.md` "Hypervisor", when a `hypervisor` source has no hypervisor option or the
  adapter's `load` capability is false. The config check refuses `url`, `...Env`, `placement` and
  `overrides` on that kind.
- **D2. Wire details.** `LoadSample.status` is `up | down | paused | unknown` (the host statuses), and
  the metrics adapter sets `HostSample.id` to the entity key.
- **D3. Node history has no disk throughput.** PVE node rrddata carries none, so those fields are
  null and the node Resources tab leaves the disk chart out (`metricCharts(m, { disk: false })`).
  Node memory maps from `memused` / `memtotal`.
- **D4. Node service is built per call.** `createNodeResourcesService` is stateless, so the
  operations and the HTTP routes build it over the hypervisor; it is not part of `AppServices`.
- **D5. Capability route.** `GET /api/vms/capabilities` gains an optional `nodeMetrics` flag; the
  node layout loader reads it to list the Resources tab.
- **D6. Demo source.** With `IP_HEALTH=fake`, `buildHealth` adds a `demo-hypervisor` source when the
  hypervisor option reports `load`.
- **D7. Doc placement.** No `docs/hypervisor-proxmox.md` exists; the two new reads and the token
  rights are listed in `docs/deploy.md` "Proxmox access", and the source in `docs/health-sources.md`.
- **D8. Shared chart.** The "Use over time" card moved to `components/use-over-time.tsx` and takes a
  `read` function, so the VM and node tabs share it.
- **D9. Tests with implementation.** Tests were written beside the implementation in each task's
  commit, not committed red first.
- **D10. e2e not run locally.** `e2e/node-resources.spec.ts` needs the Docker demo stack.
