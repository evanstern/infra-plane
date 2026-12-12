# Storage health: the mount probe and the remount rule

infra-plane watches shared storage from two sides (ADR-0032): the NAS (volumes, shares, capacity)
and each client host (does the mount still answer?). This page covers the client side: how the SSH
mount probe reads a host, and the one write the feature has, a remount through the gate. The rest
of this page (the deployment file, the Synology account, the forecast) is written with the web
phase of spec 060.

Everything below uses placeholders; replace them in deployment configuration, never in this
repository. Do not point a probe at a real host until the operator has said so for that host.

## What the SSH probe runs

The server image carries the system `ssh` client (the `openssh-client` package); the probe adds no
npm dependency. For each client host it makes one non-interactive connection:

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
