# Storage health: shares, mounts and the capacity forecast

infra-plane watches shared storage from two sides (ADR-0032): the NAS (volumes, shares, capacity)
and each client host (does the mount still answer?). It keeps its own capacity samples, fits a
line to them and says when a share, a volume or a VM disk will fill. The one write the feature
has is a remount on a client host, through the gate (ADR-0009). The design is
`specs/060-storage-health/`.

What you get once it is configured:

- a **Shares** page, `/estate/shares`, and a **Shares** group in the estate tree: Shares, then
  each NAS instance, then its shared folders (`/estate/shares/<instance>` lists one instance's
  folders), with a **Re-scan** button and the last and next scan time of each instance;
- a page per share, `/estate/shares/<instance>/<share>`, with Overview, Health, Dependencies and
  Changes tabs; its breadcrumb is Estate / Shares / instance / share;
- the **Storage report**, `/estate/reports/storage`: every share, volume and VM disk with use,
  Capacity state and fill date;
- stale or missing mounts as checks in the Health report (and on the share's and the VM's Health
  tabs), and a **Remount** action that makes a plan;
- a `storage.will-fill` item in the Inbox, under "This week", with the chart as its evidence;
- a **Storage** section in Settings (instances and mount probes), the read operations
  `list_storage`, `get_share`, `get_storage_forecast` and `storage_rescan`, and the plan operation `propose_remount`
  for agents (they may propose a remount, never approve it);
- storage as a live source for cited answers in the assistant.

Without configuration the feature is absent: the routes answer 404 and the pages show nothing.

Everything below uses placeholders; replace them in deployment configuration, never in this
repository. Do not point infra-plane at a real NAS or host until the operator has said so for that
NAS or host. Development and tests use the fakes (`IP_STORAGE=fake`) and fixture servers only.

## The deployment file

Set `IP_STORAGE_FILE` to the path of a JSON file. (JSON is YAML 1.2, so the same file is valid
YAML; no YAML parser is a dependency of this repository, so write it as JSON.) A problem names the
file, the entry and the rule, never a credential. Every field except `instances` has a default.

```json
{
  "sampling": { "every": "1h", "keepDays": 400 },
  "forecast": { "windowDays": 30, "horizonDays": 90, "minDays": 7, "fullPct": 95 },
  "instances": [
    {
      "name": "nas-a",
      "kind": "synology",
      "url": "https://nas.example.internal:5001",
      "userEnv": "IP_NAS_A_USER",
      "passwordEnv": "IP_NAS_A_PASSWORD",
      "caFile": "/run/secrets/nas-ca.pem",
      "shares": [{ "name": "downloads", "note": "Expected here" }]
    }
  ],
  "probes": [
    {
      "name": "ssh",
      "kind": "ssh",
      "user": "infra-plane",
      "keyFileEnv": "IP_MOUNT_SSH_KEY_FILE",
      "knownHostsFile": "/run/secrets/known_hosts",
      "every": "60s",
      "timeout": "5s"
    }
  ],
  "mounts": [
    {
      "host": "app-01.example.internal",
      "vm": 101,
      "mountPoint": "/mnt/media",
      "share": "nas-a/media",
      "mode": "ro",
      "probe": "ssh"
    }
  ]
}
```

| Field                                | Meaning                                                                                                                                                                                      |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sampling.every`                     | How often a capacity sample is written for each share, volume and VM disk. `<n>` with `ms`, `s`, `m`, `h` or `d`. Default `1h`.                                                              |
| `sampling.keepDays`                  | Retention advisory. The record store has no delete yet, so nothing is pruned (spec 060, deviation D9). Default 400.                                                                          |
| `forecast.windowDays`                | Days of samples the line is fitted to. Default 30.                                                                                                                                           |
| `forecast.horizonDays`               | A fill date within this many days makes the state `filling`. Default 90.                                                                                                                     |
| `forecast.minDays`                   | Days between the first and last sample before a line is fitted; with fewer the state is `unknown`. Default 7.                                                                                |
| `forecast.fullPct`                   | Percent used at or above which the state is `full`, whatever the trend. Default 95.                                                                                                          |
| `instances[].name`                   | Unique name, no `/`. It is part of the share key `share:<instance>/<share>`.                                                                                                                 |
| `instances[].kind`                   | `synology` or `proxmox` (see "Proxmox storage pools"). `fake` is refused here; it exists only through `IP_STORAGE=fake`. A second Synology is another entry; a new product is a new adapter. |
| `instances[].url`                    | Origin of the NAS's web API, `http(s)`.                                                                                                                                                      |
| `instances[].userEnv`, `passwordEnv` | Names of the environment variables that hold the read-only account. An unset variable refuses start-up, by name.                                                                             |
| `instances[].caFile`                 | PEM file of the private CA that signed the NAS certificate.                                                                                                                                  |
| `instances[].shares`                 | Shares you expect on the instance, `{name, note?}`, whether or not the read account can see them (see "Declared shares"). Names are unique per instance.                                     |
| `probes[].name`                      | Unique name; a mount names it in `probe`.                                                                                                                                                    |
| `probes[].kind`                      | `ssh`. `fake` is demo only.                                                                                                                                                                  |
| `probes[].user`, `knownHostsFile`    | The remote account and the known-hosts file the host key is checked against.                                                                                                                 |
| `probes[].keyFileEnv`                | Name of the environment variable that holds the **path** of the private key file (never the key).                                                                                            |
| `probes[].every`, `timeout`          | Probe interval (the shortest one sets the poll interval of the whole service) and the bound on one `stat`. Defaults `60s` and `5s`.                                                          |
| `mounts[].host`                      | A plain host name the probe connects to.                                                                                                                                                     |
| `mounts[].vm`                        | The VM the host runs on, when it has one: the mount's check also shows on that VM.                                                                                                           |
| `mounts[].mountPoint`                | Absolute path, matching `^/[A-Za-z0-9._/-]+$`, no `..` segment.                                                                                                                              |
| `mounts[].share`                     | `<instance>/<share>`; the instance must be listed.                                                                                                                                           |
| `mounts[].mode`                      | `rw` (default) or `ro`. A mount declared `rw` but mounted read-only is `read-only`.                                                                                                          |
| `mounts[].probe`                     | The name of a listed probe.                                                                                                                                                                  |

The credentials stay in Vaultwarden. The server reads each named variable once at start-up; they
are never written to the file, logged or put in an error.

Other variables: `IP_STORAGE=fake` (demo only: two fake instances, five shares, three mounts and 60
days of seeded history; not allowed with `IP_STORAGE_FILE` or in production), and, with it,
`IP_STORAGE_CONTROL_PORT` and `IP_MOUNT_CONTROL_PORT`, which open the demo control ports (storage:
volume status and use; mounts: a stale mount, a host that does not answer, a remount outcome).

## Proxmox storage pools

An instance of kind `proxmox` lists the storage pools of the Proxmox VE hypervisor as volumes, with
total, used and free, the health checks and the capacity forecast, as a Synology volume has. It
has no shares. It reads through the Proxmox connection the server already has
(`IP_HYPERVISOR=proxmox` with the `IP_PVE_*` settings), so the entry names no URL, credential or
CA file; `url`, `userEnv`, `passwordEnv`, `caFile` and `shares` are refused on this kind, and the
kind is refused at start-up when the hypervisor is not Proxmox.

```json
{
  "instances": [{ "name": "pve-pools", "kind": "proxmox" }]
}
```

**Rights.** `Datastore.Audit` on `/storage` and `Sys.Audit` on `/nodes` are enough; the adapter
only reads (`GET /nodes`, `GET /nodes/{node}/storage` and the pool's `rrddata`). The API token the
hypervisor already uses usually holds both.

**How pools map to volumes.**

- Each enabled pool of each online node is a volume. A disabled pool is left out; an offline node
  is skipped.
- A shared pool (one every node sees) is listed once, under its storage name, from the first node
  that reports it active. A local pool is listed per node as `<node>/<storage>`.
- `total` and `used` come from Proxmox. A pool that is not active is `unknown`, with no sizes;
  an active one is `normal`.
- A pool that is also an appliance volume (an NFS export from the NAS) shows twice, once for each
  source.

**Forecast from day one.** When a pool has fewer local samples than the forecast needs, the
forecast is fitted over the hypervisor's own history of the pool (up to 30 days) merged with the
local samples; a local sample wins at an equal time. The history is read on demand and stored
nowhere.

**Verify.** Start the server with the entry above and open the storage page: each pool appears as
a volume with its size and use. A start-up message naming this page means the hypervisor is not
set to Proxmox or the entry names a field this kind does not take. A pool missing from the list is
disabled in Proxmox, on an offline node, or hidden from the token by missing `Datastore.Audit`.

## The Synology account (read-only)

The Synology adapter reads volumes, shares and quotas through the DSM web API and **never writes**.
Create a dedicated DSM account for it:

1. Create a user, for example `infra-plane-ro`, with a long random password stored in Vaultwarden.
2. Put it in no administrators group. Give it read permission on each shared folder you want to
   see, and no write permission on any.
3. Give it the application rights it needs: **DSM** (to sign in to the web API) and **File
   Station** (to list the shared folders). Give it no other application right.
4. Allow it to sign in to the DSM web API from the infra-plane server only (the firewall or
   "allowed IP" rules of the NAS).

The adapter signs in with `SYNO.API.Auth` and sends no session name, because DSM refuses a named
session to an account outside the administrators group. It first asks for the volumes
(`SYNO.Storage.CGI.Storage`) and the shares and quotas (`SYNO.Core.Share`), which need an
administrator. When DSM answers error 105 (no permission), the adapter reads the shared folders
from `SYNO.FileStation.List` instead, and keeps doing so until it signs in again. It signs out
when the server stops. It never writes.

An account outside the administrators group sees less:

- **Volume health.** File Station does not say whether a volume is degraded. The volume shows the
  status `unknown`, and no check or inbox item reports it as a fault.
- **Volume capacity.** Each volume shows its size and use, taken from the shares on it. The history
  of its capacity continues as before.
- **Quotas and share use.** Both are empty, and the instance declares no quotas. Shares show no
  fill date; the volume carries the forecast.
- **Shared folders.** Only the folders the account may read appear. The account's own home folder
  is left out. A folder on a USB disk appears with no volume.

If File Station also refuses the account, or the account may read no shared folder, the read fails
with `Forbidden` and is shown as "not reachable" with that reason. An empty list is never shown as
healthy. To see volume health, quotas and share use, use an administrator account instead and record
that choice in your deployment notes.

The field names of the administrator calls are encoded from the documented shapes and have not been
run against a live DSM (spec 060, deviation D1). The File Station read has the shape of spec 074.
Check the first reading against your NAS before relying on it, and tell the operator what differs.

An instance that cannot be read keeps its last good data. Its shares show the read time and a
notice names the instance; nothing is shown as healthy because it could not be read.

## Re-scan: read the NAS now

The poll reads every instance once a minute. After you change something on the NAS (a folder, a
permission), press **Re-scan** on the Shares page (per instance, or **Re-scan all**), on an
instance's page or in Settings, instead of waiting. The same is the read operation
`storage_rescan` (optional `instance`; in the default tool set; it only reads the NAS) and
`POST /api/storage/rescan` (body `{"instance": "nas-a"}` or `{}`).

A re-scan signs the adapter in again first, so a permission granted since the last sign-in is
seen (a DSM session keeps the rights the account had when it signed in; the adapter also signs in
again every five minutes), then reads the share list and every share's facts. A scan that is
running for an instance is joined, not repeated. Each instance shows **Last scanned** (when the
last scan finished, even if it failed) and **Next scan**. An instance that cannot be read keeps its
last list, marked as from the last good read, with the error. The audit log records who asked for
a re-scan.

## Declared shares

An account outside the administrators group lists only the shared folders it may read, so a folder
it cannot read is simply absent. To make that visible, **declare** the share by name:

- in the deployment file, under the instance: `"shares": [{ "name": "downloads", "note": "..." }]`;
- in the app: **Add a share** on the instance's page (`/estate/shares/<instance>`), or Settings →
  Storage → Declared shares. The app stores it as a `storage-share` record; an operator only (an
  agent has no operation that changes declared shares). `POST
  /api/storage/instances/<instance>/declared-shares` (`{name, note?, disabled?}`) and `DELETE
  /api/storage/instances/<instance>/declared-shares/<name>` are the API.

The file is the baseline (ADR-0043): a share declared in the file cannot be removed in the app,
only **disabled** (and enabled again); a share the app declares can be removed. A declared name
that the NAS lists is shown once, as a normal share (declared and discovered shares merge by name).
`GET /api/storage/instances/<instance>/shares` returns both with their visibility.

A declared share the read account cannot see is shown as **Not visible**, with the reason:

| Reason           | Said when                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-read-access` | The adapter is in File Station mode (or its mode is not known): the account lacks read access, or the name does not match. Names the account and gives the fix steps. |
| `not-found`      | The adapter reads as an administrator and the NAS lists no such folder: a typo or a rename.                                                                           |
| `not-scanned`    | The instance has not been read yet (for example it is unreachable).                                                                                                   |

An instance read through File Station also carries the note "Only shares this account can read are
listed." The adapter exposes its mode (`admin` or `fileStation`) and its fix wording, so another
vendor's adapter words its own steps.

**To fix a Not visible share on a Synology NAS**: in DSM open Control Panel, Shared Folder, select
the folder, Edit, Permissions; set the read account (shown in the reason) to **Read only**, save,
and press Re-scan. infra-plane never changes permissions. The share then shows as a normal share.

## What the SSH probe runs

The server image carries the system `ssh` client (the `openssh-client` package); the probe adds no
npm dependency. Give the probe account a key that is allowed to run read-only commands on each
client host, add the host keys to the known-hosts file (`StrictHostKeyChecking=yes` is always on,
so an unknown host is refused), and mount both files into the server. For each client host it makes
one non-interactive connection:

```text
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=<file> \
    -o ConnectTimeout=5 -i <key file> <user>@<host> '<command>'
```

The command is fixed. It lists mounts with `findmnt -J -o TARGET,SOURCE,FSTYPE,OPTIONS` and, for
each declared mount point, runs `timeout 5 stat -f -c %T '<mount point>'` and notes how long it
took. Nothing else is interpolated: a host must be a plain name, and a mount point must match
`^/[A-Za-z0-9._/-]+$` with no `..` segment, or the probe refuses it before any process starts.

| Result        | Meaning                                                                 |
| ------------- | ----------------------------------------------------------------------- |
| `ok`          | Mounted, and `stat` answered within the timeout                         |
| `stale`       | Mounted, and `stat` did not answer in time or failed (a hung NFS mount) |
| `missing`     | Not in the host's mount table                                           |
| `read-only`   | Mounted read-only where the deployment file declares it read-write      |
| `unreachable` | `ssh` could not connect or timed out: the check is silent, never up     |

A refused key or a changed host key is a `Forbidden` error, not silence: it is a configuration
problem the operator must fix.

The key file, the known-hosts file and the account are deployment configuration. Keep the private
key in Vaultwarden and mount it as a file; the deployment file names the environment variable that
holds its path, never the key.

## The remount script and the sudo rule

A remount is a gated plan (ADR-0009): an operator approves it, and only then does the probe run
one command on the client host:

```text
sudo -n /usr/local/sbin/infra-plane-remount '<mount point>'
```

Install the script on each client host as `/usr/local/sbin/infra-plane-remount`, owned by root, mode
`0755`:

```sh
#!/bin/sh
# Lazily unmounts one stale mount point and mounts it again. The mount point must be in /etc/fstab.
set -eu
[ "$#" -eq 1 ] || exit 2
mp="$1"
case "$mp" in /*) ;; *) exit 2 ;; esac
case "$mp" in *[!A-Za-z0-9._/-]* | *..*) exit 2 ;; esac
awk -v m="$mp" '$1 !~ /^#/ && $2 == m { found = 1 } END { exit !found }' /etc/fstab || exit 3
umount -l "$mp" || true
mount "$mp"
```

Allow the probe's account to run that script and nothing else, in
`/etc/sudoers.d/infra-plane-remount` (check it with `visudo -cf`):

```text
infra-plane ALL=(root) NOPASSWD: /usr/local/sbin/infra-plane-remount
```

`sudo -n` never prompts, so a missing rule fails at once with `Forbidden`. A script that exits
non-zero (a mount that will not come back) is reported as a failed remount with its exit code.

## The forecast and the Capacity state

A sampling loop writes one `capacity-sample` record per share, volume and VM disk every
`sampling.every`. A share's size is its quota, or its volume's size when it has none. A VM disk's
size is the hypervisor's configured disk, and its use is the host-metrics source's disk percent.
An instance that was not read at that moment is skipped, so an outage never writes flat copies that
would bend the line.

The forecast is a least-squares line through the used bytes of the last `forecast.windowDays`. It
needs at least `forecast.minDays` days between the first and last sample and 24 samples; with less
it says "Not enough history yet (n days)" and the state is `unknown`. A line that does not rise
gives no fill date. Otherwise the fill date is where the line reaches the total. A volume whose
instance serves its own history (a `proxmox` instance does) borrows it while it has fewer than 24
local samples, so its forecast does not wait a week.

| State     | Meaning                                                               |
| --------- | --------------------------------------------------------------------- |
| `ok`      | A fit exists and the fill date is past the horizon (or there is none) |
| `filling` | The fill date is within `forecast.horizonDays`                        |
| `full`    | Use is at or above `forecast.fullPct`, whatever the trend             |
| `unknown` | Not enough history                                                    |

`full` uses the warn colour, not the danger colour. A `filling` or `full` subject is an Inbox item
under "This week"; the item's evidence is the chart, with the samples solid, the forecast dashed
to the fill date, and the total as the threshold.
