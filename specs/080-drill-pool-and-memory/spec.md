# Feature Specification: Drill pool, memory limit and safe devices

**Feature branch:** `task-112-drill-pool` · **Card:** TASK-112 · **Spec:** 080
**Status:** Final. Amends spec 049. ADR-0040 stands.

## Context

- Proxmox removes every permission on a VM's own path when the VM is destroyed. A drill right on
  `/vms/<drill id>` is therefore gone after one drill, and the next drill fails with 403. A right on a
  resource pool stays. Proxmox adds the rights of the pool to the rights of each VM in the pool.
- The throwaway VM starts with the memory of the original. On a busy host that can exhaust memory and
  stop other VMs.
- A restored VM keeps PCI and USB passthrough lines. Starting it would take the device from the
  original VM.
- A restore of about 180 GB over the network takes close to the fixed 30 minutes of the adapter.

## Design decisions

- **D1. Pool.** `IP_DRILL_POOL` (optional) names a resource pool. The restore call sends it as `pool`.
  Unset: the call is as before. The value must match `^[A-Za-z0-9][A-Za-z0-9._-]*$`; another value
  refuses start-up. The app does not create the pool and grants no right.
- **D2. Memory limit.** `IP_DRILL_MEMORY_MIB` (optional, whole number, 512 to 1048576). When the
  restored VM has more memory than the limit, the adapter sets `memory` to the limit and `balloon` to 0
  before the start. A VM at or under the limit is not changed. Unset: no change, as before. The
  adapter reads `memory` as a number, as a numeric string, or as `current=<n>`; absent means 512. Every config write in `prepare` waits for its task when Proxmox answers with a UPID, so the limit is applied before any start; `start` refuses a VM above the limit with `Forbidden`.
- **D3. Passthrough.** After the restore, a `hostpciN` key, or a `usbN` key whose value is not a
  `spice` device, stops the drill: the VM is destroyed and the error is `Invalid`, naming the keys and
  not their values. `start` makes the same check and refuses with `Forbidden`.
- **D4. Restore time.** `IP_DRILL_RESTORE_TIMEOUT_MIN` (optional, whole number, 5 to 1440, default 120)
  is the budget of the restore task only. Other tasks keep the present budget. If the gate has a
  shorter limit on the restore step, that limit must not cut the restore short.
- **D5. Order in `prepare`.** Restore, passthrough check, network links down, marker, memory. The
  present clean-up on an error covers every step.
- **D6. Only with Proxmox.** The three settings are refused with `IP_DRILL=fake` or without `IP_DRILL`,
  as the present Proxmox drill settings are.
- **D7. Rights.** `docs/restore-drills.md` lists the exact rights: on `/pool/<pool>` `VM.Allocate`,
  `VM.Audit`, `VM.Monitor`, `VM.PowerMgmt`, `VM.Config.Network`, `VM.Config.Options`, and
  `VM.Config.Memory` when D2 is used; `Datastore.AllocateSpace` and `Datastore.Audit` on the drill
  storage and the backup storage; `VM.Backup` on the source VM; `SDN.Use` on the bridge. It warns that
  a right on `/vms/<id>` is removed at tear-down.

## Success criteria

- **SC1** With a pool, the restore request holds `pool`. Without one, it does not.
- **SC2** Against a fixture that removes a VM's own permissions at destroy and keeps the pool's, two
  drills in a row pass with rights on the pool only.
- **SC3** A 32768 MiB VM with a limit of 4096 starts with `memory=4096` and `balloon=0`. A 2048 MiB VM
  is not changed.
- **SC4** A restored VM with `hostpci0` never starts and is removed.
- **SC5** A restore longer than 30 minutes (fake clock) passes with the default budget.
- **SC6** Each bad setting refuses start-up and names the variable.
- **SC7** The present drill tests and the port contract suite pass.
