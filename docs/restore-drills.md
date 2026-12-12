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

| Variable              | Needed         | Meaning                                                        |
| --------------------- | -------------- | -------------------------------------------------------------- |
| `IP_DRILL`            | to turn it on  | `proxmox`, or `fake` for the demo (refused in production).     |
| `IP_DRILL_VMID_RANGE` | with `proxmox` | First and last VM id the adapter may use, such as `9900-9949`. |
| `IP_DRILL_NODE`       | with `proxmox` | The node the throwaway VMs are restored on.                    |
| `IP_DRILL_STORAGE`    | with `proxmox` | The storage the restored disks go to.                          |
| `IP_DRILLS_FILE`      | no             | JSON file with the checks of each VM's drill (below).          |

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

The token already used for the hypervisor needs these rights on the drill VMs and the storage,
in addition to what the other features use:

- on the VM id range: create (restore), configure, power (start and stop), allocate disks, and
  delete;
- on the storage: allocate space;
- on the guest: the guest-agent audit and file-read rights.

Where your setup allows it, scope the extra rights to the drill range and the one storage, so
that the token cannot delete any other VM.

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
   without starting it.
3. Sets `link_down=1` on every network device (`net0`, `net1`, ...), keeping their other
   options. The restored VM has no network before it ever starts.
4. Adds the tag `infra-plane-drill` to the VM (existing tags are kept) and writes a description
   that names the plan.
5. Before starting: checks the id is in range, the tag is present and every network link is
   down, and refuses otherwise. Then starts the VM.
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
