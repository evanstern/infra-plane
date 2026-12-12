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
the next drill fails. In-guest checks (section 4) also need the guest agent's command-execution
right on the pool; check the exact privilege name for your Proxmox release, since it has moved
between releases. Without `IP_DRILL_POOL` the restore call has no pool and the rights must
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

A drill passes when the VM boots, the guest agent answers, and every required declared check
passes. Database and application checks are described next.

## In-guest checks

Spec 067 and ADR-0046 add three check kinds that run **inside the restored VM**, through the QEMU
guest agent. The restored VM's network links are down, so nothing reaches it over the network:
infra-plane asks the guest agent to run a command and reads its exit code and output. The kinds
are `command`, `http` and `database`. They go under `checks` for a subject, after the boot, agent
and file checks, in the order written.

```json
[
  {
    "subject": "vm:9001",
    "bootTimeoutSec": 300,
    "checks": [
      {
        "kind": "database",
        "engine": "postgres",
        "database": "shop",
        "runAs": "postgres",
        "query": "select count(*) from orders",
        "rowsAtLeast": 1
      },
      { "kind": "http", "url": "http://localhost:8080/health", "bodyMatches": "ok" },
      { "kind": "command", "argv": ["systemctl", "is-active", "backup-agent"], "required": false }
    ]
  }
]
```

Options every in-guest check shares:

| Key          | Default | Meaning                                                                                                                                                                                                                        |
| ------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `required`   | `true`  | A failed required check fails the proof. A failed `false` (advisory) check is listed in the proof and the proof can still pass.                                                                                                |
| `retrySec`   | `120`   | A failing check is tried again until it passes or this many seconds pass (0 to 3600, at most the subject's `bootTimeoutSec`). A service may still be starting after the guest agent answers. A missing program is not retried. |
| `timeoutSec` | `30`    | The limit of one attempt (1 to 600).                                                                                                                                                                                           |
| `runAs`      | none    | `command` and `database` only: a local user in the guest that runs the command (through `runuser`).                                                                                                                            |

Each result keeps one line of detail ("exit 0, output matched", "3 rows") and at most 1 KB of
output as evidence, with credential-shaped text and the secret removed. A database check keeps
the row count and the first cell (cut to 200 characters), never whole rows.

Startup refuses a bad declaration. The message names the file, the subject, the check's index and
kind, the rule it breaks, and the section of this page to read. The adapter must be able to run
commands in the guest (`exec`); `fake` and `proxmox` can.

The adapter needs the guest agent's `exec` right on the guest (PVE: `VM.GuestAgent.Unrestricted`
on the drill VM range), which is more than file reads. Grant it on the drill range only.

### Command checks

Run any program in the guest and test its exit code and output. The program is an `argv` **list**
(never a shell string), so nothing is split, expanded or quoted by a shell. Use it for anything the
other kinds do not cover, including service checks.

| Key             | Default | Meaning                                              |
| --------------- | ------- | ---------------------------------------------------- |
| `argv`          | needed  | The program and its arguments, 1 to 64 strings.      |
| `exitCode`      | `0`     | The exit code that counts as a pass (0 to 255).      |
| `stdoutMatches` | none    | A regular expression the standard output must match. |

```json
{ "kind": "command", "argv": ["test", "-s", "/var/lib/app/app.db"] }
```

To verify: run the same argv in the VM by hand (as the same `runAs` user) and see the exit code with
`echo $?`. After a drill, the proof's checks list shows `command <program>: passed` and the detail.

**Service checks** are command checks. No container runtime is assumed; write the one the VM uses.

```json
{ "kind": "command", "argv": ["systemctl", "is-active", "--quiet", "app.service"] }
{ "kind": "command", "argv": ["docker", "inspect", "-f", "{{.State.Running}}", "app"],
  "stdoutMatches": "^true" }
{ "kind": "command", "argv": ["podman", "inspect", "-f", "{{.State.Running}}", "app"],
  "stdoutMatches": "^true" }
```

- `systemctl is-active` exits 0 when the unit is active. A unit that is still starting is retried
  until `retrySec`.
- `docker inspect` and `podman inspect` print `true` for a running container. For Podman run
  rootless containers as their owner: add `"runAs": "<owner>"`.

### HTTP checks

Fetch a URL **on the guest itself** and test the status and body. It runs `curl` in the guest, or
`wget` when `curl` is absent; with neither the check fails with "no HTTP client in the guest".
(`wget` needs the GNU version: it reads the status from `-S` headers. BusyBox `wget` cannot.)

| Key           | Default | Meaning                                                                                                                               |
| ------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `url`         | needed  | `http://` or `https://` on `localhost`, `127.0.0.1` or `[::1]`. No user name or password in it. Any other host is refused at startup. |
| `status`      | `200`   | The expected HTTP status.                                                                                                             |
| `bodyMatches` | none    | A regular expression the response body must match.                                                                                    |

```json
{ "kind": "http", "url": "http://localhost:8080/health", "status": 200, "bodyMatches": "ok" }
```

To verify: in the VM, `curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:8080/health`
prints the status. A drill that fails here names the status ("status 500, expected 200").

### Database checks

Run one query with the engine's own client in the guest and test the result. A driver registry
turns the check into the client's command; the engines are below. The `command` kind covers any
other engine.

| Key            | Default | Meaning                                                                                   |
| -------------- | ------- | ----------------------------------------------------------------------------------------- |
| `engine`       | needed  | `postgres`, `mysql` or `sqlite`.                                                          |
| `database`     | none    | The database name; for `sqlite` the database file path (needed).                          |
| `user`         | none    | The database login name, when it is not the local user's.                                 |
| `query`        | needed  | One query. It runs in the guest, on the restored data.                                    |
| `rowsAtLeast`  | `1`     | The result must have at least this many rows.                                             |
| `valueMatches` | none    | A regular expression the first cell of the first row must match (not with `rowsAtLeast`). |
| `runAs`        | none    | A local user in the guest, for peer or socket login.                                      |
| `secret`       | none    | `{ "env": "<VAR>" }`: log in with a password (see below). Not for `sqlite`.               |

**How a check logs in.** Default: no secret. Set `runAs` to a local user and the client logs in as
that user over the local socket (PostgreSQL peer login as `postgres`, MariaDB or MySQL socket
login as `root`). To use a password instead, set `secret`:

- `secret.env` names an environment variable of the infra-plane process. The deployment fills it
  from the secret store (Vaultwarden); the file holds the name, never the value.
- The value is read when the plan is applied. It reaches the guest only in that one command's
  environment (`PGPASSWORD` or `MYSQL_PWD`), never in the argument list, a log line, the audit, the
  proof or the evidence. The guest agent has no environment field, so the adapter starts `sh`, which
  reads the value from the call's input and runs the client with it.
- If the variable is unset at apply time, that check fails with "secret <VAR> is not set" and is
  not run.

#### PostgreSQL

Client `psql` (run with `-X -w -A -t`, so no startup file, no prompt, plain rows).

```json
{
  "kind": "database",
  "engine": "postgres",
  "database": "shop",
  "runAs": "postgres",
  "query": "select count(*) from orders",
  "rowsAtLeast": 1
}
```

With a password: drop `runAs`, add `"user": "app"` and `"secret": { "env": "PG_DRILL_PASSWORD" }`
(the guest's `pg_hba.conf` must accept password login on the local socket or `127.0.0.1`).

To verify: in the VM, `sudo -u postgres psql -X -A -t -d shop -c 'select count(*) from orders'`
prints the row the check will see. A pass shows as "1 row, first value 1824" in the drill's detail.

#### MySQL and MariaDB

Client `mysql` (`--batch --skip-column-names`). It serves MariaDB too.

```json
{
  "kind": "database",
  "engine": "mysql",
  "database": "shop",
  "runAs": "root",
  "query": "select count(*) from orders"
}
```

With a password: `"user": "app"` and `"secret": { "env": "MYSQL_DRILL_PASSWORD" }`.

To verify: in the VM, `sudo mysql --batch --skip-column-names -D shop -e 'select count(*) from orders'`.

#### SQLite

Client `sqlite3`, opened read-only. `database` is the file path in the guest.

```json
{
  "kind": "database",
  "engine": "sqlite",
  "database": "/var/lib/app/app.db",
  "query": "select count(*) from users",
  "rowsAtLeast": 1
}
```

SQLite has no password, so `secret` is refused. To verify: in the VM,
`sqlite3 -readonly /var/lib/app/app.db 'select count(*) from users'`.

#### Failure messages

| Message                          | Meaning                                                       |
| -------------------------------- | ------------------------------------------------------------- |
| `psql not found`                 | The engine's client is not installed in the guest.            |
| `query failed (exit N): ...`     | The client ran and failed; the first error line is kept.      |
| `N rows, expected at least M`    | The query ran and returned too few rows.                      |
| `secret <VAR> is not set`        | The environment variable is empty in the infra-plane process. |
| `the guest agent did not answer` | The agent stopped answering while the check ran.              |

## Archive drills

A service that is backed up as an archive file (the archive folder, `IP_BACKUP_ARCHIVE_DIR`) is
drilled without a VM (spec 082, ADR-0047). The drill copies the newest **verified** archive (the
one whose `.sha256` sidecar matched) to a scratch folder on a **drill host**, unpacks it, checks the
declared files and commands inside it, records a restore proof and removes the folder. Nothing is
started and nothing outside the scratch folder is touched. `IP_DRILL` (VM drills) and
`IP_DRILL_ARCHIVE` are independent: set either, or both.

### Settings

| Variable                    | Needed        | Meaning                                                                                    |
| --------------------------- | ------------- | ------------------------------------------------------------------------------------------ |
| `IP_DRILL_ARCHIVE`          | to turn it on | `ssh`, or `fake` for the demo (refused in production).                                     |
| `IP_DRILL_ARCHIVE_HOST`     | with `ssh`    | The host that runs the drills, as in host access, such as `vm:<vmid>`.                     |
| `IP_DRILL_ARCHIVE_BASE`     | with `ssh`    | Absolute path of the folder the drill account owns, such as `/var/lib/infra-plane-drills`. |
| `IP_DRILL_ARCHIVE_MAX_GB`   | no            | Largest archive a drill copies, in GB (1 to 10000). Default 50.                            |
| `IP_BACKUP_ARCHIVE_DIR`     | with `ssh`    | The archive folder the drill reads (already used by the archive backup source).            |
| `IP_HYGIENE` and hosts file | with `ssh`    | The drill host is reached through host access; its entry needs a `drill` account (below).  |

A wrong or missing value stops start-up with a message that names the variable and points here.

### Set up the drill host

1. Pick a host with enough free space for **twice** the largest archive (the copy and the unpacked
   tree), and the tools for your archive formats: `tar` (with `gzip`, `zstd` or `xz` as the files
   need), `unzip` for `.zip`, plus `sha256sum`, `realpath` and `df` (coreutils).
2. Create an unprivileged account that owns the base folder and nothing else. It needs no sudo:

```sh
useradd --create-home --shell /bin/sh --comment "infra-plane drill" svc-drill
passwd --lock svc-drill
install -d -m 700 -o svc-drill -g svc-drill /var/lib/infra-plane-drills
install -d -m 700 -o svc-drill -g svc-drill /home/svc-drill/.ssh
# paste the PUBLIC key; the private key lives in the secret store
echo "ssh-ed25519 AAAA...example drill@example.internal" > /home/svc-drill/.ssh/authorized_keys
chown svc-drill:svc-drill /home/svc-drill/.ssh/authorized_keys
chmod 600 /home/svc-drill/.ssh/authorized_keys
```

3. Add the account to the host's entry in the hosts file (`docs/host-hygiene.md`, section 4), next
   to the read-only account, or through the host access page:

```json
{
  "entity": "vm:9001",
  "address": "drill-host.example.internal",
  "user": "svc-ro",
  "identityEnv": "IP_HOST_KEY_RO",
  "knownHostsPath": "/etc/infra-plane/known_hosts",
  "drill": { "user": "svc-drill", "identityEnv": "IP_HOST_KEY_DRILL" }
}
```

4. Set the variables and declare the service's checks in `IP_DRILLS_FILE`. A `service:<name>`
   entry takes `files` (existence, optional `sha256`) and `command` checks only; paths and commands
   run inside the unpacked folder, as the drill account. `http`, `database` and `runAs` are refused:

```sh
IP_DRILL_ARCHIVE=ssh
IP_DRILL_ARCHIVE_HOST=vm:9001
IP_DRILL_ARCHIVE_BASE=/var/lib/infra-plane-drills
```

```json
[
  {
    "subject": "service:wiki",
    "files": [{ "path": "/data/db.sqlite" }],
    "checks": [{ "kind": "command", "argv": ["ls", "data"] }]
  }
]
```

### What a drill does

1. Restore: checks free space, creates `drill-<id>` with a marker file, streams the archive in,
   compares its hash with the sidecar, lists the archive and refuses an absolute or `..` entry, then
   unpacks with safe options (tar: no owner, no permissions from the archive).
2. Check: the `unpack` check (hash, listing, unpack), then your files and commands.
3. Record, and teardown (always): the folder is removed only when its marker file is present.

A changed hash, a refused entry, a missing tool or a failed unpack is a **failed proof**, not a
failed restore. No space, an unreachable host or a failed copy fails the step and records nothing.
Formats: `.tar`, `.tar.gz` and `.tgz`, `.tar.zst`, `.tar.xz`, `.zip`; another name is refused when
the drill is planned. A leftover folder raises an inbox item with a cleanup action.

### How to verify

Plan one drill for a service (the Backups tab, or "Plan a drill" on its unproven-backup item), read
the plan (archive, size, host and folder), and approve it. Check the proof shows `unpack`, your
files and commands as passed, and that `ls /var/lib/infra-plane-drills` on the drill host is empty
afterwards.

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
   A declared `command`, `http` or `database` check also runs a command in the guest through the
   guest agent's `exec` and `exec-status` calls. Those commands run as the guest agent's user (or
   `runAs`), so keep them to reads.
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
5. For each VM that matters, ask which files prove it is healthy and which service, query or URL
   shows the app works; write `IP_DRILLS_FILE` (file, `database`, `http` and `command` checks).
   Check the QEMU guest agent is installed and enabled in those VMs, and the client programs
   (`psql`, `mysql`, `sqlite3`, `curl`) exist. For a password login, ask where the secret lives,
   name an environment variable for it, and have the deployment fill it from the secret store.
6. Set `IP_DRILL=proxmox`, restart, and check the Backups tab of a VM shows drills as configured.
7. Plan one drill by hand, read the plan, and approve it. Check the VM is removed afterwards.
