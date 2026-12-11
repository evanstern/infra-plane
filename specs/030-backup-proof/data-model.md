# Data model: Backup proof (spec 030)

Types below are the core's shapes. Wire views in `packages/contracts/src/backups.ts` mirror them
as zod schemas (ADR-0021).

## SubjectKey

A string: `vm:<vmid>` or `service:<name>`. The kind keeps a VM and a service with the same name
apart (spec edge case).

## Subject (derived, not stored)

| Field | Type | Notes |
|---|---|---|
| key | SubjectKey | |
| kind | `"vm"` \| `"service"` | |
| name | string | VM name from the inventory, or the declared service name |
| intervalHours | number | from the declared list's defaults or the service entry |
| graceRatio | number | from the declared list's defaults |
| notBackedUp | string \| null | the reason, when declared "not backed up on purpose" |
| origin | `"inventory"` \| `"declared"` \| `"undeclared"` \| `"orphaned"` | |

`undeclared` and `orphaned` subjects are listed but never counted as gaps (FR-011).

## Backup (read from a source each pass, not stored)

| Field | Type | Notes |
|---|---|---|
| id | string | the source's id: hypervisor volume id, or path relative to the archive root |
| sourceName | string | the configured source name |
| subject | SubjectKey | |
| at | Date | completion time as the source reports it |
| outcome | `"ok"` \| `"failed"` \| `"in-progress"` | `failed` only from sources that report failed runs |
| sizeBytes | number \| null | null for a failed run with no artifact |
| verification | Verification | |

### Verification

| Field | Type | Notes |
|---|---|---|
| state | `"verified"` \| `"failed"` \| `"unverified"` \| `"pending"` | FR-003 |
| reason | string \| null | for example "no sidecar", "malformed sidecar", "checksum mismatch" |
| checkedAt | Date \| null | when the check ran |

Rule: `verified` only when an actual check passed (FR-003).

## SourceState (per source, in memory)

| Field | Type | Notes |
|---|---|---|
| name | string | |
| kind | `"hypervisor"` \| `"archive"` | |
| reachable | boolean | |
| lastReadAt | Date \| null | last successful read |
| error | string \| null | the last failure, shown on the page (FR-007) |

When a source fails, its last good backups are kept and marked stale.

## SubjectState (derived, served to UI, MCP and Q&A)

| Field | Type | Notes |
|---|---|---|
| subject | Subject | |
| newest | Backup \| null | |
| recent | Backup[] | newest first, at most 20 |
| sizeTrend | number[] | sizes of up to 10 recent successful backups, oldest first |
| proof | ProofSummary | |
| flags | Flag[] | ordered by severity (research R6) |
| stale | boolean | true when any source contributing to it is unreachable |

`Flag` is one of: `no-backup`, `restore-failed`, `verification-failed`, `overdue`, `size-drop`,
`unproven`, `proof-stale`.

### ProofSummary

| Field | Type | Notes |
|---|---|---|
| newestPassed | RestoreProof \| null | |
| newest | RestoreProof \| null | |
| ageDays | number \| null | age of `newestPassed` |

## RestoreProof (record type `restore-proof`, append-only)

| Field | Type | Notes |
|---|---|---|
| id | string | `urn:infra-plane:restore-proof:<ulid>` |
| version | number | record version, always 1 |
| createdAt | Date | when it was recorded |
| subject | SubjectKey | top-level, so `where` filters work |
| backupSourceName | string | |
| backupId | string | the source's id for the proven backup |
| backupAt | Date | copied at recording, so the proof survives pruning (FR-020) |
| performedAt | Date | when the restore was done; not after `createdAt` |
| restoredTo | string | free text, at most 200 characters |
| checks | string | what was checked, at most 2,000 characters |
| outcome | `"passed"` \| `"failed"` | |
| evidence | string | free text, at most 10,000 characters |
| author | `{ kind: "operator", actor: string }` | TASK-40 will add `{ kind: "drill", ... }` |

Validation:

- `performedAt` must not be after `createdAt`, nor before `backupAt`.
- The backup must exist at the source at recording time.
- Text fields are redacted with the same redactor as task logs before storage.

## Plan action `vm.backup`

Added to `PLAN_ACTIONS`. Params: `{ storage?: string, mode?: "snapshot" }`.

- `storage` defaults to `IP_BACKUP_VM_STORAGE`, else the storage of the VM's newest backup. With
  neither, the plan is refused with `precheck-failed`.
- `mode` is `snapshot` in this slice, so the VM keeps running (FR-025).
- The plan's expected result names the VM, the storage, the mode and the newest backup's size
  (FR-022).
- Drift uses the existing fingerprint. A running backup sets the VM's `lock`, so a second plan
  fails precheck and an approved plan fails drift (FR-023).
- `destructive` is false.

## Configuration (environment)

| Variable | Default | Purpose |
|---|---|---|
| `IP_BACKUP_SUBJECTS_FILE` | unset | path to the declared-list JSON (research R5) |
| `IP_BACKUP_ARCHIVE_DIR` | unset | the archive root; unset means no archive source |
| `IP_BACKUP_REFRESH_SEC` | 300 | refresh interval, 30–3600 |
| `IP_BACKUP_VERIFY_BYTES` | 2147483648 | hashing budget per pass |
| `IP_BACKUP_PROOF_MAX_AGE_DAYS` | 180 | proof age limit |
| `IP_BACKUP_VM_STORAGE` | unset | default target storage for `vm.backup` |
| `IP_BACKUP_STEP_DEADLINE_MIN` | 240 | step deadline for `vm.backup`, 15–1440 (research R11) |
