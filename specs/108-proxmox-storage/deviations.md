# Deviations: spec 108 (TASK-108)

- **D1.** (T004, R4) A `proxmox` instance also refuses `caFile`, beside the four fields R4 names.
  The adapter reads through the hypervisor's own connection, which has its own CA file
  (`IP_PVE_CA_FILE`); a per-instance CA would be silently ignored, so it is refused.
- **D2.** (T004, D5) The connection settings are the `IP_PVE_*` variables (the task text said
  `IP_PROXMOX_*`). The storage wiring builds its own PVE client from the parsed hypervisor
  configuration (`config.hypervisor`), not from the hypervisor object, so no hypervisor-wiring
  change was needed.
- **D3.** (T002) The fixture's rrddata series ends at the start of the current day (real clock),
  because the adapter's `days` window is cut against the clock and the shared contract suite uses
  the real clock for its deadlines.
- **D4.** (T001) The service's instance view copies only `volumes`, `shares` and `quotas` from the
  port capabilities; `history` is internal and the contract schema is unchanged.
