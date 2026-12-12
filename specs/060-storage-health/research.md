# Research: Storage health (spec 060)

## R1. Storage port

```ts
// packages/core/src/ports/storage.ts
type VolumeStatus = "normal" | "degraded" | "crashed" | "unknown";
interface StorageCapabilities { volumes: boolean; shares: boolean; quotas: boolean }
interface StorageVolume { id: string; name: string; status: VolumeStatus;
  totalBytes: number | null; usedBytes: number | null; at: Date }
interface StorageShare { name: string; volumeId: string | null; protocols: ("nfs" | "smb" | "other")[];
  usedBytes: number | null; quotaBytes: number | null; at: Date }
interface StoragePort { readonly instance: string; readonly kind: string;
  capabilities(): StorageCapabilities;
  listVolumes(deadline: Date): Promise<StorageVolume[]>;
  listShares(deadline: Date): Promise<StorageShare[]> }
```

Read-only. `PortError` codes Unreachable | Forbidden | Invalid | Unsupported; no credential in a
message. One port object per configured instance; the composition root builds N of them from any
mix of adapter kinds.

## R2. Synology adapter (Q-A)

DSM Web API over HTTPS, read-only user (no admin rights beyond read; a user in a group with no
write share permissions). Session: `GET /webapi/entry.cgi?api=SYNO.API.Auth&version=6&method=login
&account=…&passwd=…&session=infra-plane&format=sid` → `data.sid`; send `_sid` on each call; logout
on dispose. Volumes: `api=SYNO.Storage.CGI.Storage&version=1&method=load_info` →
`data.volumes[]` (`id`, `status`, `size.total`, `size.used` as strings of bytes). Shares:
`api=SYNO.Core.Share&version=1&method=list&additional=["vol_path","share_quota","quota_value"]`
→ `data.shares[]` (`name`, `vol_path`). DSM error codes 105/119 → Forbidden (re-login once on 119
session timeout), 400-series auth errors → Forbidden. Field names must be verified against a
live DSM before production (record as a deviation; the fixtures encode the documented shapes).
TLS: CA file option, as the Proxmox adapter does.

## R3. Mount-probe port (Q-B)

```ts
type MountState = "ok" | "stale" | "missing" | "read-only" | "unreachable";
interface MountProbeCapabilities { remount: boolean }
interface ProbedMount { mountPoint: string; source: string | null; fstype: string | null;
  state: MountState; latencyMs: number | null; at: Date }
interface MountProbePort { readonly name: string; readonly kind: string;
  capabilities(): MountProbeCapabilities;
  probe(host: string, mounts: { mountPoint: string; mode: "rw" | "ro" }[], deadline: Date): Promise<ProbedMount[]>;
  remount(host: string, mountPoint: string, deadline: Date): Promise<void> }
```

## R4. SSH adapter

Spawns the system `ssh` client (no new npm dependency) with `-o BatchMode=yes -o
StrictHostKeyChecking=yes -o UserKnownHostsFile=<file> -i <key> -o ConnectTimeout=5`. Probe runs
one fixed command per host: `findmnt -J -o TARGET,SOURCE,FSTYPE,OPTIONS` then, per mount,
`timeout 5 stat -f -c %T <mp>` (exit 124 → `stale`). Mount points are validated against
`^/[A-Za-z0-9._/-]+$` before use; no shell interpolation of anything else. Remount runs
`sudo -n /usr/local/sbin/infra-plane-remount <mp>`; docs ship that script (umount -l then
mount <mp>) and the one-line sudoers rule. The server image must include `openssh-client` (check
the Dockerfile; add it if absent). Tests inject the spawn function; none opens a connection.

## R5. Samples and forecast (Q-C)

Record type `capacity-sample` `{ id, subject, usedBytes, totalBytes, at }`; one per subject per
sampling interval (hourly default); pruned past retention (400 days) by the sampling loop through
the store's query and a delete if the store supports it, else kept (record as deviation if no
delete exists). Forecast: least squares of used bytes on time over the last `windowDays` (30);
needs ≥ 7 days span and ≥ 24 samples; slope ≤ 0 → no fill date; fill date = time the line reaches
total; state `full` at ≥ 95% used, `filling` when fill date within `horizonDays` (90), `ok`
otherwise, `unknown` without enough history. Chart series: samples (`--chart-1`), forecast the
same series dashed to the fill date or the horizon, threshold at total.

VM disks: subjects `vm:<id>/disk` with total from the hypervisor's configured disk size and used
from the metrics source's disk % of the VM's host (TASK-66); missing either → no sample.

## R6. Checks (joins the health service)

Check source `storage`: one check per declared client mount (`storage:mount:<host>:<mp>`, kind
`share`, entity the share key; also placed on the VM through the host's placement) and one per
NAS volume (`storage:volume:<instance>/<id>`, kind `volume`, entity none or the shares on it).
`ok` → success; `stale`, `missing`, `read-only` → failure with the reason; `unreachable` → no
result (so the health rules call it silent). Add `share` and `volume` to the check kinds.

## R7. Capacity family

`ok` (Circle:filled, ok, mid), `filling` (TrendingUp, info, mid), `full` (HardDrive or
CircleAlert per the shared-icon rule, warn, solid), `unknown` (CircleHelp, unknown, pale,
dashed). Run `node scripts/check-tokens.mjs`; record the addition in the additions proposal's
built list if that document keeps one.

## R8. Dependencies

TASK-66 (health service, metrics source) merged. TASK-68 (alerts) open: once on main, storage
checks reach alert groups with no code here. TASK-38 (scheduler) merged: sampling runs in the
storage service's own loop, as health polling does, because a job's context carries only source
probes; a `storage.sample` job kind can come later.
