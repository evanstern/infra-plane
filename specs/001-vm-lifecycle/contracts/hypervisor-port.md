# Contract: hypervisor port

The core reaches a hypervisor only through this port (Principle II). Types are in
`packages/core/src/ports/hypervisor.ts`. The Proxmox VE adapter and the fake adapter both pass
the contract suite in `packages/core/test/contract/hypervisor.contract.ts`.

## Operations

| Operation | Input | Output | Notes |
|---|---|---|---|
| `capabilities()` | — | `HypervisorCapabilities` | Static, per adapter |
| `listNodes()` | — | `Node[]` | |
| `listVms()` | — | `Vm[]` | QEMU VMs only; templates excluded |
| `getVm(ref)` | `VmRef` | `Vm \| null` | Fresh read, used for the drift check |
| `listSnapshots(ref)` | `VmRef` | `Snapshot[]` | Excludes the hypervisor's "current" pseudo-entry |
| `precheck(ref, action, params)` | | `{ ok: true } \| { ok: false, reason }` | Per-target check at plan time: storage snapshot support, memory-state blockers, VM lock, name rules |
| `start(ref)` | | `TaskRef` | |
| `shutdown(ref, { timeoutSec })` | | `TaskRef` | Graceful only; MUST NOT force-stop (FR-015) |
| `reboot(ref, { timeoutSec })` | | `TaskRef` | |
| `createSnapshot(ref, { name, description, includeMemory })` | | `TaskRef` | |
| `rollback(ref, { name })` | | `TaskRef` | MUST NOT start the VM afterwards; a snapshot with memory state resumes running by design, and the plan states this |
| `taskStatus(taskRef)` | | `{ status: running \| ok \| failed, exitMessage }` | |
| `taskLog(taskRef, { fromLine })` | | `{ lines: { n, text }[], nextLine }` | Incremental tail |

## Capabilities

```ts
interface HypervisorCapabilities {
  power: { start: boolean; shutdown: boolean; reboot: boolean };
  snapshots: { create: boolean; rollback: boolean; memoryState: boolean };
  configDigest: boolean;   // getVm returns a configDigest usable for drift detection
  taskLog: boolean;        // taskLog supported; else only taskStatus
}
```

The UI and the agent tools hide any action whose capability is false (FR-022). A target-level
limit (for example a disk on storage without snapshot support) is reported by `precheck`.

## Errors

Adapters throw only these typed errors; the core never sees a vendor error.

| Error | Meaning |
|---|---|
| `Unreachable` | The hypervisor did not answer |
| `NotFound` | The VM, snapshot or task does not exist |
| `Forbidden` | The credential lacks the named privilege; the message names the privilege, never the credential |
| `Conflict` | The VM is locked or in a state that refuses the action |
| `Invalid` | Bad input (for example a snapshot name the hypervisor rejects) |

## Contract suite (both adapters)

1. `listVms` returns only QEMU VMs and excludes templates.
2. `getVm` on a missing VM returns `null`. On a present VM, its fields match `listVms`, except
   `configDigest`, which only `getVm` fills (when the capability is true).
3. Each action returns a task ref whose status reaches `ok`, and the VM reaches the expected
   state.
4. `shutdown` on a VM that ignores it ends `failed` and leaves the VM running.
5. `createSnapshot` then `listSnapshots` shows the snapshot with its description and memory flag.
6. `rollback` restores the snapshot and leaves the VM stopped when it was taken without memory.
   With memory, the VM ends running.
7. `taskLog` returns every line exactly once across repeated calls with `nextLine`.
8. `precheck` refuses: a snapshot name that breaks the name rule; a memory snapshot when
   `memoryState` is false or the VM's configuration blocks it; any action on a locked VM; a
   snapshot on storage without snapshot support.
9. Every failure surfaces as one of the typed errors above.

The fake adapter runs the suite in CI. The Proxmox adapter runs it in CI against recorded HTTP
fixtures, and against a real host only when `IP_TEST_PVE_URL` is set (never in public CI).
