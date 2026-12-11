# Contract: backup-source port and hypervisor port extension (spec 030)

## Backup-source port (`packages/core/src/ports/backup-source.ts`)

```ts
export type SubjectKey = `vm:${number}` | `service:${string}`;

export interface SourceBackup {
  readonly id: string;               // stable within the source
  readonly subject: SubjectKey;
  readonly at: Date;
  readonly outcome: "ok" | "failed" | "in-progress";
  readonly sizeBytes: number | null;
  readonly verification: {
    readonly state: "verified" | "failed" | "unverified" | "pending";
    readonly reason: string | null;
    readonly checkedAt: Date | null;
  };
}

export interface BackupSourceCapabilities {
  readonly verification: "checksum" | "native" | "none";
  readonly reportsFailedRuns: boolean;
}

export interface BackupSourcePort {
  readonly name: string;                         // from configuration
  readonly kind: "hypervisor" | "archive";
  capabilities(): BackupSourceCapabilities;
  listBackups(deadline: Date): Promise<SourceBackup[]>;
}
```

Rules:

- Adapters throw only `PortError` with codes `Unreachable`, `Forbidden` or `Invalid`.
- `listBackups` never writes to the source.
- `verified` is returned only after a check passed.
- An adapter with `verification: "none"` returns `unverified` for every backup.
- An adapter with `reportsFailedRuns: false` never returns `outcome: "failed"`.
- Ids are stable across calls while the backup exists.

### Contract suite (`packages/core/test/contract/backup-source.contract.ts`)

`backupSourceContract(name, setup)` with a harness that provides fixtures:
`verified`, `mismatch`, `noSidecar` (archive only), `inProgress` (archive only), `failedRun`
(when `reportsFailedRuns`), and `unreachable()`. A case whose fixture the harness omits is
skipped. Cases:

1. Lists every fixture backup with its subject key, time and size.
2. Maps each fixture to the expected verification state.
3. Returns the same ids on two calls.
4. Throws `Unreachable` when the source cannot be read, within the deadline.
5. Leaves the source byte-for-byte unchanged (the harness compares a snapshot).

Both adapters run it: `backup-archive` over a temp directory, `backup-hypervisor` over the fake
hypervisor.

## Hypervisor port extension (`packages/core/src/ports/hypervisor.ts`)

```ts
export interface HypervisorBackup {
  readonly id: string;          // the hypervisor's volume id
  readonly vmid: number;
  readonly node: string;
  readonly storage: string;
  readonly at: Date;
  readonly outcome: "ok" | "failed";
  readonly sizeBytes: number | null;
  readonly verification: "ok" | "failed" | null;
}

// HypervisorCapabilities gains:
readonly backups: { readonly list: boolean; readonly create: boolean };

// HypervisorAction gains:
| { readonly kind: "vm.backup"; readonly storage: string; readonly mode: "snapshot" }

// HypervisorPort gains:
listBackups(): Promise<HypervisorBackup[]>;
backup(ref: VmRef, opts: { storage: string; mode: "snapshot" }): Promise<TaskRef>;
```

Rules:

- With `backups.list` false, `listBackups` returns an empty list.
- With `backups.create` false, `backup` throws `Invalid`, and the gate refuses `vm.backup` as
  `unsupported`.
- `precheck(ref, { kind: "vm.backup" })` refuses a locked VM and an unknown storage.
- The hypervisor contract suite gains: list backups, start a backup and wait for its task,
  and refuse a backup of a locked VM. Read-only runs skip the start case.

## Fake hypervisor

- Seeds backups for some VMs, including one with `verification: "failed"`, one failed run, and
  one backup of a VM that is not in the inventory.
- `backup()` uses `startTask` and appends a backup when the task finishes.
- `failNext("backup", message)` injects a failure.
- `setBackupsUnreachable(on)` makes `listBackups` throw `Unreachable`. The demo control server
  exposes it as `POST` and `DELETE /backups/unreachable`.
