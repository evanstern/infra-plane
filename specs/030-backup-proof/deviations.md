# Deviations (spec 030, TASK-39)

## Phase 2

### D1. Proxmox API verification for research R3

Source: the Proxmox VE API viewer data, `https://pve.proxmox.com/pve-docs/api-viewer/apidoc.js`
(read on 2026-12-10, current PVE release). Each endpoint below was read from that file.

| R3 claim | Result |
|---|---|
| `GET /nodes/{node}/storage?content=backup` | Verified. Parameter `content` ("Only list stores which support this content type") also `enabled`, `storage`. Rows carry `active`, `enabled`, `content`. Privilege differs from R3: the API lists only storages where the token has `Datastore.Audit` or `Datastore.AllocateSpace` on `/storage/<storage>`. |
| `GET /nodes/{node}/storage/{storage}/content?content=backup` | Verified. Fields `volid`, `vmid`, `ctime`, `size`, `verification` exist. Privilege: `Datastore.Audit` or `Datastore.AllocateSpace` on `/storage/{storage}`. |
| `vmid`, `ctime`, `size` are always present | Different. All three are optional in the schema. The adapter skips an item without `vmid` or `ctime` (no subject or no time) and reports a missing `size` as null. |
| `verification.state` is `ok` or `failed` when the storage verifies | Different. The docs say the field is "only useful for PBS storages", and `state` is a free string. The adapter maps `ok` to ok, `failed` to failed, and anything else or absent to null (unverified). Directory and NFS storages never verify, so their backups show unverified. |
| `GET /nodes/{node}/tasks?typefilter=vzdump&errors=1` | Verified. `typefilter`, `errors` (boolean), `limit` (default 50), `since`, `source` exist. Row fields: `upid`, `type`, `id`, `status`, `starttime`, `endtime`, `user`. Privilege: the token sees its own tasks, or all tasks with `Sys.Audit` on `/nodes/<node>`. Add `Sys.Audit` on `/nodes/<node>` to docs/deploy.md (Phase 6): without it the failed-run list shows only tasks that the token started. |
| `POST /nodes/{node}/vzdump` with `vmid`, `storage`, `mode=snapshot` | Verified. `vmid` is a `pve-vmid-list` string, `storage` is a storage id, `mode` enum is `snapshot`, `suspend`, `stop`. Returns a string (the UPID). |
| Privileges `VM.Backup` and `Datastore.AllocateSpace` to start | Verified ("VM.Backup on any VM, and Datastore.AllocateSpace on the backup storage"). |

### D2. Failed vzdump task to vmid

A single-guest vzdump task carries the vmid in the UPID and in the task row `id` field. A
multi-guest job task carries an empty or non-numeric `id`. The adapter reports a failed task only
when `id` is a positive integer. It drops a failed task with no numeric `id`, because a
`HypervisorBackup` needs a `vmid` and the port has no subject-less run. Phase 3 must treat the
failed-run list as best effort.

### D3. Failed-run shape in the Proxmox adapter

A failed run has no volume, so the adapter sets `id` to the UPID, `storage` to `"(unknown)"`,
`at` to the task `endtime` (else `starttime`), `sizeBytes` to null and `verification` to null.
`HypervisorBackup.storage` has no "none" value and the hypervisor contract suite needs a
non-empty string.

### D4. Storage seen from several nodes

A shared storage lists the same volumes on every node. The adapter de-duplicates by `volid` and
keeps the first node that listed it.

## Phase 3

### D5. "No backup" counts successful backups only

FR-010 says "no source holds a backup". The core counts a backup only when its outcome is `ok`.
A subject that has only failed runs, or only an in-progress backup, carries the `no-backup` flag.
A failed run is not a backup, and the Proxmox adapter reports failed runs as best effort (D2), so
the flag must not depend on them. `newest` in the subject state is still the newest completed
backup of any outcome, so the page can show a failed run. Overdue, size drop and verification
failure read the newest successful backup.

### D6. Flags on `undeclared` and `orphaned` subjects

FR-011 says neither origin counts as a gap. The core gives these subjects no flag except
`verification-failed`, because a bad checksum on a backup that exists is data risk, not a gap. A
service declared `notBackedUp` carries no flag while it has no backup. Once it has one, the other
flags apply.

### D7. Source failure and `stale`

FR-007 marks a subject stale when "its source" cannot be read, but a source does not declare
which subjects it serves. A subject is stale when a source that holds some of its backups is
unreachable, or when it has no successful backup and any source is unreachable. The second case
stops a missing source from reading as a confirmed gap. Before the first successful inventory read,
backups of unknown VMs are left out, not listed as `orphaned`.

### D8. `author.actor` and proof dates

The wire schema gives `author.actor` as one string. The core writes the operator's `subject`
claim. The issuer stays in the audit entry, which the surface writes. `backupAt` and `performedAt`
are stored as `Date` per data-model.md. A store may hand them back as ISO strings, so every reader
goes through `asDate`.

### D9. `recordProof` accepts only a successful backup

A failed run or an in-progress backup has nothing to restore. `recordProof` refuses a proof
against one with `bad-input`. data-model.md says only "the backup must exist"; the narrower rule
follows from what a restore proof proves.

### D10. Gate defers storage resolution until the VM is located

`prepare()` is synchronous and does not know the VM. For `vm.backup` it validates `storage` and
`mode` and returns no steps. `planChange` then resolves the storage (plan param, then
`backupDefaultStorage`, then the storage of the VM's newest successful backup, else
`precheck-failed`) after `locate()` and builds the step and the precheck. The documented order
holds for every other action. An unknown VM gives `not-found` before the storage is resolved.

## Phase 4

### D11. One file reader for secrets and the declared list

`loadConfig(env, read)` reads the subjects file through the same injectable `read` that reads
`X_FILE` secrets. A bad or unreadable file is a `ConfigError` problem that names
`IP_BACKUP_SUBJECTS_FILE` and the path, never the file content. The file schema is strict: a
misspelled key is an error, and duplicate service names are refused.

### D12. `buildQaPorts` takes the backup service as an optional fourth argument

`buildQaPorts(config, hypervisor, factories?, backups?)` registers the `backups` source after the
hypervisor source only when a service is given, so existing callers and tests stay valid. The
production composition and `createApp` always pass one. `QaAdapterFactories` gains a required
`sourceBackups` factory, as the other adapters have.

### D13. `source-backups` reads a narrow view

`createBackupsSource` takes `{ state(): BackupState | Promise<BackupState> }`, which the
`BackupService` satisfies. The contract suite's slow-source cases need a read that can stall, and
the service's own `state()` is synchronous. The source never calls `subject()`: `state()` already
carries the newest backups and the proof summary the sheet needs.

### D14. Not-operator is tested through the service

A signed-in session is always an operator (a viewer cannot sign in), so the 403 `not-operator`
path cannot be reached with a real session. The test harness wraps `recordProof` so a test can make
the service refuse as it would a non-operator, and checks that the route audits the refusal.

### D15. First read and start-up

`GET /api/backups`, the SSE open and `list_backups` call `refreshNow()` once when the service has
no successful read yet (`readAt` null), so a request that arrives before the first poll is served
real data. `index.ts` and `dev.ts` start the service; `index.ts` and `dev.ts` stop it at shutdown.
The proof route's audit arguments name the key, source, backup id and outcome; the evidence and
check text stay out of the log.


## Phase 5

### D16. The web learns `backups.create` from a new route, `GET /api/backups/capabilities`

The web app had no way to read hypervisor capabilities, and the inventory and backup state
payloads carry none. FR-026 needs the button absent without `backups.create`. A new operator-only
route returns `{ backupsCreate: boolean }` (`backupCapabilitiesSchema` in contracts) from
`hypervisor.capabilities().backups.create`, audited as `backups.capabilities`. The inventory page,
the VM page and the subject page read it in their loaders; a failed read hides the button.

### D17. New state-table families `Verification` and `Backup flag`

Badges render through `StatusBadge`, so the state table gained 11 entries (Verification: verified,
failed, unverified, pending; Backup flag: the seven flags). Flags use the `action`, `info`,
`violet` and `stale` hues because `danger` and `warn` are reserved by name. The gallery's state
count rises from 37 to 48: `e2e/gallery.spec.ts` (Phase 6) must expect 48.

### D18. Proof age and proof column

The row shows the newest passed proof with its age in days. With no passed proof, it shows the
newest failed proof and how long ago it ran.

### D19. Plan card summary

`vm.backup` shows a summary line (VM, storage, mode) built from the plan params. The last backup
size comes from the gate's `expectedResult` sentence, which the card already shows.


## Phase 6

### D20. Restore proof outcome gets its own state family (T049)

The proof table and the Backups row badge used the `Outcome` family, whose labels are
"succeeded" and "failed". A new family `Restore proof` has two states, `passed` and `failed`, so
every surface matches the proof form and `restoreProofSchema`. The state table gains 2 entries,
so the gallery count rises from 48 to 50 (this supersedes the 48 in D17). `e2e/gallery.spec.ts`
now expects 50. Two new tests (UI row, web proof table) failed on the old wording first.

### D21. T048 quickstart run: results

Run on 2026-12-11 against a fresh demo stack (`up -d --build --wait`). Light: the full `pnpm e2e`
(26 tests, includes `e2e/backups.spec.ts`). Dark: `e2e/backups.spec.ts` again under a temporary
config with `colorScheme: "dark"`, confirmed by `data-theme="dark"` on the page (4 of 4 pass).
The e2e spec was run a third time on the same stack in light and passes (it is rerunnable).

| Section | Result |
|---|---|
| 1 Gates | `pnpm check` green. |
| 2 Demo stack | Starts healthy. Archive and hypervisor sources both show online. |
| 3 Backup state | Pass, with the ordering note in D22. Unreachable and recovery pass; the page names the source within about one refresh (30 s in the demo). |
| 4 Restore proof | Pass. Row shows "passed 0d ago" and the audit page lists `backups.record_proof` with the operator. |
| 5 Back up now | Steps 1–3 pass: the plan applies, and a second open Backups page updates without a reload. Step 4 not run: see D23. |
| 6 Agent tools and Q&A | `list_backups` over MCP returns both sources and all subjects (pass). The Ask half is not reproducible: see D23. |
| 7 E2E | Pass (above). |

### D22. Demo ordering differs from quickstart section 3 step 2

Flags sort by severity, and a VM with no backup (demo-off) also carries "no backup". The page
lists "no backup" for two subjects first (the `queue` service and demo-off), then demo-db (failed
verification, overdue), then `wiki` (failed verification). The e2e asserts that the first two rows
are exactly those two subjects. The quickstart text is accurate in spirit and is left as is.

### D23. Two quickstart steps cannot run against the demo stack

- **Section 5 step 4 (second backup while one runs).** The fake hypervisor does not lock a VM
  during a backup and the fake task ends in about 50 ms, and the fake control port has no hook to
  lock a VM. The refusal is covered by `packages/core/test/gate-backup.test.ts` ("refuses a second
  plan while the VM is locked"). Adding a lock hook to the fake control port is left to the
  operator: it widens the fake's surface.
- **Section 6 Ask.** The scripted demo model (`packages/llm-fake`) has no backup script. Asking
  "When was db last backed up..." cites the VM demo-db from the hypervisor source, not the backup
  state. The backup Q&A source is covered by the `source-backups` contract and unit tests.

### D24. Fixture archive age and the 60-second rule

The archive adapter treats a file modified in the last 60 seconds as "in progress" and skips it
(R4). The fixture archives get the modification time of the checkout. A stack started less than a
minute after checkout would briefly list no archives. CI backdates the fixtures before it starts the stack.
The e2e also waits for the archive listing to refresh.
