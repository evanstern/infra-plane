# Spec 108: Proxmox storage capacity source (TASK-108)

**Status:** ready · **Task:** TASK-108 · **ADR:** ADR-0091 · **Operator pick (2026-12-12 20:51Z):**
"Storage port, Proxmox adapter"

## Why

The operator cannot see each Proxmox storage pool's size, use and free space, and the capacity
forecast (spec 060, TASK-43) only covers the storage appliance. Proxmox reports capacity per pool
(`GET /nodes/{node}/storage`) and keeps its history (`/nodes/{node}/storage/{storage}/rrddata`).
The backups adapter lists storages only to find backup content.

## User stories

1. **Pools as volumes (P1).** An operator adds a storage instance of kind `proxmox` to the storage
   file. The storage page lists every enabled, active Proxmox storage pool as a volume with total,
   used and free, health checks and the capacity forecast, exactly like a Synology volume.
2. **Forecast from day one (P2).** A pool with too few local samples gets its forecast from the
   hypervisor's own history (up to 30 days), so it does not wait a week.
3. **Wrong set-up is clear (P2).** A `proxmox` instance with no Proxmox hypervisor configured
   refuses start-up with a message naming the doc page.

## Requirements

- **R1. Adapter.** `createProxmoxStorage({ instance, client })` implements `StoragePort` with kind
  `proxmox`, capabilities `{ volumes: true, shares: false, quotas: false, history: true }`. It reads
  `GET /nodes` then `GET /nodes/{node}/storage` for each online node. A pool is a volume:
  - id `<storage>` for a shared pool (listed once, from the first node that reports it active),
    `<node>/<storage>` for a local pool; name the same;
  - `totalBytes` and `usedBytes` from `total` and `used`;
  - status `normal` when active and enabled, `unknown` when inactive, disabled pools left out.
  `listShares` throws Unsupported.
- **R2. History capability.** `StorageCapabilities.history` (optional, false when absent) and
  optional `volumeHistory(id, days, deadline)` returning `{ at, usedBytes, totalBytes }[]`. The
  Proxmox adapter reads storage rrddata (`timeframe=month`, `cf=AVERAGE`), skipping null rows.
- **R3. Forecast backfill.** When a volume's local samples in the window are fewer than
  `minSamples` and the port has `history`, the storage service fits the forecast over the adapter's
  history merged with local samples (local wins at equal times). Read on demand by `forecast()`, not
  on every poll; nothing extra is stored.
- **R4. Config.** Storage file instance `{ "name": "<name>", "kind": "proxmox" }`: no URL or
  credentials; it reads through the configured Proxmox hypervisor connection (`IP_HYPERVISOR=proxmox`).
  `url`, `userEnv`, `passwordEnv` and `shares` are refused on this kind. Refused at start-up when
  the hypervisor is not Proxmox, naming `docs/storage.md`.
- **R5. Token rights.** `Datastore.Audit` on `/storage` (and `Sys.Audit` on `/nodes`) is enough;
  the doc says so.
- **R6. Fake.** The fake storage adapter gains `history` with a deterministic series from the
  injected clock, so the demo shows a backfilled forecast. The contract suite covers `history`.
- **R7. Docs.** `docs/storage.md` section for kind `proxmox`: config example, rights, how pools map
  to volumes, verify.

## Success criteria

- **SC1.** Adapter tests against the PVE fixture server: shared pool listed once, local pools per
  node, inactive as unknown, disabled left out, offline node skipped, history mapped.
- **SC2.** Service test: a volume with 3 local samples and 30 days of adapter history gets a fitted
  forecast; without `history` it reports not enough data, as today.
- **SC3.** Config tests: a valid `proxmox` instance; refused fields; refused without a Proxmox
  hypervisor.
- **SC4.** No credential in any error (adapter errors reuse the hypervisor client's redaction).

## Out of scope

Proxmox storage content listing, writes of any kind, Ceph-specific health, and LXC volumes.
