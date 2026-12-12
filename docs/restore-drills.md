# Restore drills: set-up and what the adapter changes

A backup is only proven when a restore of it has been checked. A restore drill restores one
backup of a VM into a throwaway VM, checks it, records the result as a restore proof, and removes
the throwaway VM. Each drill is a plan that the operator approves; a schedule only proposes
drills. The decisions are in ADR-0040; the design is `specs/049-restore-drills/`.

## A real hypervisor needs the operator's go-ahead

A drill creates and destroys VMs. Do not point infra-plane at a real hypervisor until the
operator has said so. Development and tests use the fake adapter (`IP_DRILL=fake`) and a
stand-in for the Proxmox API only. Everything below uses placeholders (`example.internal`,
`node-a`); replace them in deployment configuration, never in this repository.

## Settings at a glance

| Variable                       | Needed         | Meaning                                                        |
| ------------------------------ | -------------- | -------------------------------------------------------------- |
| `IP_DRILL`                     | to turn it on  | `proxmox`, or `fake` for the demo (refused in production).     |
| `IP_DRILL_VMID_RANGE`          | with `proxmox` | First and last VM id the adapter may use, such as `9900-9949`. |
| `IP_DRILL_NODE`                | with `proxmox` | The node the throwaway VMs are restored on.                    |
| `IP_DRILL_STORAGE`             | with `proxmox` | The storage the restored disks go to.                          |
| `IP_DRILL_POOL`                | no             | Resource pool the throwaway VM joins (section 3).              |
| `IP_DRILL_MEMORY_MIB`          | no             | Memory limit of the throwaway VM in MiB, 512 to 1048576.       |
| `IP_DRILL_RESTORE_TIMEOUT_MIN` | no             | Minutes the restore may take, 5 to 1440. Default 120.          |
| `IP_DRILLS_FILE`               | no             | JSON file with the checks of each VM's drill (below).          |

Unset `IP_DRILL` and the feature is absent: no drill action is offered. `IP_DRILL=proxmox` reuses
the hypervisor settings (`IP_HYPERVISOR=proxmox`, `IP_PVE_URL`, `IP_PVE_TOKEN_ID`,
`IP_PVE_TOKEN_SECRET`); no drill secret exists, and none is written to a file or the repository.

## 1. Choose the VM id range

Pick a block of VM ids that no VM uses and that nothing will use, for example `9900-9949`.

- Each drill takes the lowest free id in the block, so the block's size is the number of drills
  that can exist at once. Ten is plenty for one operator.
- The range is a hard limit. The adapter refuses to start, stop, read or destroy any VM outside
  it, and a start-up check refuses a block that already holds a VM it did not create.
- Do not reuse the block for anything else. A VM that is not a drill VM in the block is reported
  and blocks the feature until it is moved.

Set `IP_DRILL_VMID_RANGE=9900-9949`.

## 2. Choose the node and the storage

- `IP_DRILL_NODE`: the node that will run the throwaway VMs. It needs room for the biggest VM
  you drill (memory is only used while it runs; disks are restored in full).
- `IP_DRILL_STORAGE`: the storage the restored disks go to. Use one with room for a full copy of
  the biggest VM. Disks are deleted when the drill is torn down.
- The backup itself may be on any storage the node can read.

## 3. Give the API token the rights it needs

Proxmox removes every right on a VM's own path (`/vms/<id>`) when it destroys the VM. A right
on that path is gone after one drill, and the next drill fails with 403. Grant the rights on a
resource pool instead: Proxmox adds the rights of the pool to each VM in the pool.

1. Create a resource pool by hand, such as `drills`. infra-plane does not create it and grants
   no right.
2. Set `IP_DRILL_POOL=drills`. The restore call then puts the throwaway VM into the pool. The
   value starts with a letter or digit and holds only letters, digits, dot, underscore and
   hyphen. Any other value refuses start-up.
3. Give the API token these rights:

| Path                                            | Rights                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `/pool/<pool>`                                  | `VM.Allocate`, `VM.Audit`, `VM.Monitor`, `VM.PowerMgmt`, `VM.Config.Network`, `VM.Config.Options` |
| `/pool/<pool>`, only with `IP_DRILL_MEMORY_MIB` | `VM.Config.Memory`                                                                                |
| the drill storage and the backup storage        | `Datastore.AllocateSpace`, `Datastore.Audit`                                                      |
| the source VM, `/vms/<source id>`               | `VM.Backup`                                                                                       |
| the bridge of the restored network devices      | `SDN.Use`                                                                                         |

Warning: do not grant the drill rights on `/vms/<id>`. Proxmox removes them at tear-down, and
the next drill fails. Without `IP_DRILL_POOL` the restore call has no pool and the rights must
sit on the VM path; that works for one drill only.

## Memory limit, passthrough and restore time

- `IP_DRILL_MEMORY_MIB`: a throwaway VM starts with the memory of the original. When the
  restored VM has more memory than the limit, the adapter sets `memory` to the limit and
  `balloon` to 0 before the start. A VM at or under the limit is not changed. Unset: no change.
- Passthrough: a restored VM keeps `hostpciN` and `usbN` lines, and starting it would take the
  device from the original VM. After the restore the adapter checks for a `hostpciN` key, or a
  `usbN` key that is not a `spice` device. If it finds one, it destroys the VM and the drill
  fails with the key names (never their values). `start` makes the same check.
- `IP_DRILL_RESTORE_TIMEOUT_MIN`: the budget of the restore task only, default 120 minutes. A
  restore of about 180 GB over the network takes close to 30 minutes. Other tasks keep a fixed
  30-minute budget.
- The three settings are refused with `IP_DRILL=fake` or without `IP_DRILL`.

## 4. Declare the checks (optional)

`IP_DRILLS_FILE` points to a JSON file. Without an entry, a VM's drill runs the boot and
guest-agent checks only.

```json
[
  {
    "subject": "vm:9001",
    "bootTimeoutSec": 300,
    "files": [
      { "path": "/etc/app/app.conf" },
      { "path": "/var/lib/app/app.db", "sha256": "<64 hexadecimal characters>" }
    ]
  }
]
```

- `subject`: `vm:<vmid>` of the VM that is backed up (not of the throwaway VM).
- `bootTimeoutSec`: how long to wait for the VM to boot and the guest agent to answer. Whole
  number from 10 to 3600. Default 300.
- `files`: each file is read through the guest agent. Without `sha256` the file must exist. With
  it, the file's SHA-256 must match (case does not matter). A file the agent cannot read in full
  fails its checksum check.
- Unknown keys, a duplicate `subject` and a malformed value refuse start-up, naming the entry.
- A file check needs the QEMU guest agent in the VM. Without it, the guest-agent check fails and
  the file checks are reported "not run".

A drill passes when the VM boots, the guest agent answers, and every declared file check passes.
Database and application checks are not built yet.

## What the adapter changes on the hypervisor

Only VMs in the id range. In order, for one drill:

1. Reads the list of VMs, to find the lowest free id in the range.
2. Restores the backup volume to that id on the node and storage, with new MAC addresses, and
   without starting it. With `IP_DRILL_POOL` the restore puts the VM into the pool.
3. Checks the restored VM for passthrough devices (destroys it if any). Then sets `link_down=1` on every network device (`net0`, `net1`, ...), keeping their other
   options. The restored VM has no network before it ever starts.
4. Adds the tag `infra-plane-drill` to the VM (existing tags are kept) and writes a description
   that names the plan. With `IP_DRILL_MEMORY_MIB`, lowers `memory` to the limit and sets
   `balloon` to 0 when the VM has more memory.
5. Before starting: checks the id is in range, the tag is present and every network link is
   down, no passthrough device is present and the memory is not above `IP_DRILL_MEMORY_MIB`, and refuses otherwise. Then starts the VM.
6. Reads the VM status and pings the guest agent while the VM boots, and reads each declared file
   through the guest agent. These are reads; nothing is written in the guest.
7. Tear-down: checks the id is in range and the tag is present, stops the VM hard, and destroys it
   with its disks (`purge` and `destroy-unreferenced-disks`).

If a step after the restore fails, the adapter destroys the VM it just created. A failed
tear-down leaves the VM in place, and it shows in the inbox as a drill VM left behind. The
adapter never touches the original VM, its backups or its network.

## Clean up by hand

A drill VM left behind has the tag `infra-plane-drill`, an id in your range, and its network
links down. The inbox item "A drill VM was left behind" offers a clean-up plan. To do it by hand:

1. In the hypervisor, check the VM's tags and description: only a VM with the `infra-plane-drill`
   tag and an id in your range is a drill VM. If it is not, leave it alone and tell the operator.
2. Stop the VM (hard stop) if it is running.
3. Destroy it with its disks: in the web interface tick "Purge from job configurations" and
   "Destroy unreferenced disks"; on the node's command line, `qm destroy <vmid> --purge 1
   --destroy-unreferenced-disks 1`.
4. Reload infra-plane's inventory; the inbox item closes when no marked VM is found.

## Set-up checklist (for a guided flow)

1. Confirm the operator agrees to let infra-plane restore and delete VMs on the node.
2. Find a free block of VM ids; confirm none exists in it. Set `IP_DRILL_VMID_RANGE`.
3. Confirm the node and storage and the room on the storage. Set `IP_DRILL_NODE` and
   `IP_DRILL_STORAGE`.
4. Confirm the token's rights (step 3 above).
5. For each VM that matters, ask which files prove it is healthy; write `IP_DRILLS_FILE`. Check
   the QEMU guest agent is installed and enabled in those VMs.
6. Set `IP_DRILL=proxmox`, restart, and check the Backups tab of a VM shows drills as configured.
7. Plan one drill by hand, read the plan, and approve it. Check the VM is removed afterwards.
