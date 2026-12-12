# Deviations: spec 110 (TASK-110)

Numbered by the plan item they depart from.

- **D1.** The contract suite lives next to the other suites in
  `packages/core/test/contract/host-housekeeping.contract.ts`. `refreshUpdates` returns a task the
  caller follows with a `taskStatus` method on the same port (the Proxmox adapter reuses the task
  reader of the hypervisor adapter). The port reads take a `deadline`, as the storage port does.
- **D2.** The Proxmox adapter takes a `PveClient` built from the parsed `IP_PVE_*` settings in
  `apps/server/src/housekeeping-wiring.ts`; `createProxmoxStorage` is not on main.
  `GET /nodes/{node}/disks/smart` is read only for a disk whose list entry says `UNKNOWN`.
- **D3.** The fake lives inside `packages/hypervisor-fake` (`src/housekeeping.ts`), not in a new
  package: it avoids a new workspace package and lockfile change, and the fake hypervisor already
  owns the demo node names. Its deadline check uses the injected clock.
- **D4.** Security-update age is tracked in memory (first time this process saw each pending
  security package at a version). It is not persisted, so a restart restarts the grace. A record
  type would touch the record-store port, the startup checks and the Postgres store for one date;
  left for a follow-up if the restart reset proves a nuisance. The health view has no `degraded`
  or `unknown` check state (`up | down | flapping | silent`), so degraded and down are failing
  results (the health source is read with `downAfter: 1` so one shows at once) and unknown records
  no result; the node view and the node's Health tab text carry the exact word.
- **D5.** The plan target is a new `node` kind (`{ kind: "node", adapter, node, name, vmid: null }`)
  and the fingerprint carries the node name, the pending-list hash and count and the counter. The
  action takes `params.node` (no `vmid`, `host` or `workloadId`). The risk table marks it not
  risky: a package-list refresh has nothing to snapshot.
- **D6.** The HTTP route is `GET /api/nodes/:node/housekeeping`; the operation is
  `get_host_housekeeping` (read, default tool set, `node` optional). The demo turns on `fake` in
  `deploy/compose.demo.yaml` and `apps/server/src/dev.ts` wires it.
- **D7.** The panel does not use the status badge (its state table would need a new family and a
  token review); it shows the state word with a mark. The e2e could not run here (needs the demo
  stack).
- **D8.** The fake hypervisor's node is `node-a`; the sample SSD at 85 percent is `/dev/sdb`.
