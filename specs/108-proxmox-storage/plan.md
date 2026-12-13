# Plan: spec 108 (TASK-108)

- **D1.** Port (`packages/core/src/ports/storage.ts`): `history?: boolean` in capabilities,
  `volumeHistory?(id, days, deadline)`. Contract suite case skipped when false.
- **D2.** Adapter in `packages/hypervisor-proxmox/src/storage.ts`, exported from the package (it
  needs the PVE client and its fixture server; no new package). Fixture server routes for
  `/nodes/{node}/storage` and storage rrddata.
- **D3.** `packages/storage-fake`: `history` series.
- **D4.** `packages/core/src/app/storage/service.ts` `forecast()`: backfill per R3 (only for
  `volume:` subjects).
- **D5.** `apps/server/src/config.ts` storage file schema: kind `proxmox` and its refusals;
  `storage-wiring.ts` builds it from the hypervisor client (expose a way to get the PVE client from
  the hypervisor wiring, or build one from the same `IP_PROXMOX_*` settings the hypervisor uses);
  start-up check R4.
- **D6.** ADR-0091: a hypervisor's storage pools are storage-port volumes; history is an optional
  storage-port capability.
- **D7.** Docs.
