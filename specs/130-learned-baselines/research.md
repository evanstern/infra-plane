# Research: spec 130 (TASK-103)

Findings that fixed what the adapters read. The network was reachable, so both come from the
upstream source, read on 2026-12-13.

## R1. Beszel stats records and retention (adapter `beszel`)

Source: `henrygd/beszel`, `internal/records/records.go` (`CreateLongerRecords`) and
`internal/records/records_deletion.go` (`deleteOldSystemStats`), `main` branch.

- A stats collection (`system_stats`, `container_stats`, also `pve_stats`) holds records of one
  `type` per resolution. The agent writes `1m` records; Beszel builds the longer ones by averaging
  shorter ones: `1m` to `10m` (needs 9), `10m` to `20m` (2), `20m` to `120m` (6), `120m` to `480m`
  (4). A longer record is the mean of the period that ends at its creation time (`longerTimeDuration`
  is negative: 10, 20, 120, 480 minutes).
- Retention by type, deleted by age: `1m` 1 hour, `10m` 12 hours, `20m` 1 day, `120m` 7 days, `480m`
  30 days.
- `system_stats.stats` is a JSON object whose `cpu` is the host CPU percent (`system.Stats.Cpu`,
  field `json:"cpu"`). `container_stats.stats` is a JSON array of `{ n, c, m, ... }` where `n` is the
  container name, `c` its CPU percent and `m` its memory (`container.Stats`, `json:"n"`, `json:"c"`,
  `json:"m"`). These are the shapes the existing metrics source already reads for `container_stats`.

What the adapter does with it: for each type that overlaps the asked window it reads the records
(`system='<id>' && type='<type>' && created>=... && created<...`), spreads each record over the hours
its period covers, and keeps, per hour, the finest type that covers at least half of the hour. A
30-day window therefore reads `480m` for the oldest weeks, `120m` for the last week, and the finer
types for the last day. A baseline longer than 30 days has nothing older to read, so `weeks` above
4 only helps once the rollup holds the points.

Assumption to verify against a live Beszel: the stats collections expose `created` as a filterable
and sortable field (PocketBase adds `created` to every collection, and Beszel's own UI filters on
it). The fixture server encodes this assumption; a live run would confirm it.

## R2. Proxmox RRD `month` (adapter `hypervisor`)

Source: `proxmox/pve-cluster`, `src/PVE/RRD.pm`, `master` branch.

- The current RRD layout ("pve9" format) serves `month` as 30-minute resolution, 1440 points (30
  days). The older "pve2" layout serves `month` as 12-hour resolution, 70 points.
- `hour`, `day` and `week` are coarser or shorter than a baseline needs: `week` is 30-minute points
  for 7 days (current layout) and 3-hour points (older), so only `month` reaches back 4 weeks.

What the adapter does: reads `month` for the VM or node and averages the points to hours. On the
older layout the 12-hour points leave hours without a reading and the detector is silent for them
(documented in `docs/metrics-history.md`); the rollup is the answer there.
