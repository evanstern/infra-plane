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
