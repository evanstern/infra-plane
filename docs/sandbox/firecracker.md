# The Firecracker sandbox adapter

`IP_SANDBOX=firecracker` runs each sandbox as a [Firecracker](https://firecracker-microvm.github.io)
microVM: its own kernel, no network device, a throwaway copy of a prepared root filesystem, and a
scratch disk at `/work`. It is the closest match to "a microVM per session". Read
[README.md](README.md) first.

> Do not point infra-plane at a real host until the operator has said so. Development and tests
> use a scripted fake host and never need KVM. This page uses placeholders (`demo-web`,
> `/srv/example`); put real values in deployment configuration only.

## Host requirements

- An x86_64 or aarch64 Linux host with KVM: bare metal, or a VM with nested virtualisation turned
  on. `/dev/kvm` must be readable and writable by the account that runs the commands (usually
  through the `kvm` group).
- The `firecracker` and `jailer` release binaries (same version) on the host's path, or their
  absolute paths in the keys below.
- `socat`, `cp`, `truncate`, `mkfs.ext4` (e2fsprogs) and GNU `find` on the host.
- With the jailer on (the default), the account that runs the commands must be allowed to run it,
  which in practice means root, and `IP_SANDBOX_FC_UID` / `IP_SANDBOX_FC_GID` name an unprivileged
  user and group the VMM drops to. Use ids that nothing else uses.
- A guest kernel (an uncompressed `vmlinux` built for Firecracker) with virtio-blk, virtio-vsock
  and ext4 built in, and a base root filesystem built as below.
- Firecracker runs on the app's own host, or on a host reached through host access
  (`IP_SANDBOX_FC_HOST`, an entity with a **drill** account that may run the commands above). Running
  Firecracker inside the app's container is out of scope.

## Building the guest kernel and root filesystem

The guest kernel comes from the Firecracker project's recommended configuration; follow their
documentation and put the result at a path such as `/srv/example/fc/vmlinux`.

The base root filesystem is built once, by the operator, with `build-rootfs.sh` from this repository
(`packages/sandbox-firecracker/guest/`). The app never builds it.

```sh
# 1. Export a container image that holds your check tools (sh, base64, tr, head, mktemp, timeout).
podman create --name fc-base registry.example.internal/check-tools@sha256:0000000000000000000000000000000000000000000000000000000000000000
podman export fc-base -o /tmp/fc-base.tar
# 2. Build the ext4 image (as root: it keeps file ownership). Size in MB defaults to 1024.
sudo sh packages/sandbox-firecracker/guest/build-rootfs.sh /tmp/fc-base.tar /srv/example/fc/base.ext4 1024
```

The script unpacks the export, adds the guest agent (`/usr/local/bin/ip-agent.sh`), copies `socat`
from the build host when the image has none, adds an `/sbin/init` that mounts `/proc`, `/sys`,
`/dev`, a tmpfs `/tmp` and the scratch disk (`/dev/vdb`) on `/work` and then starts the agent, and
writes the image with `mkfs.ext4 -d`. The agent listens on vsock port 5000.

## Settings

| Variable                   | Needed          | Default            | Meaning                                                        |
| -------------------------- | --------------- | ------------------ | -------------------------------------------------------------- |
| `IP_SANDBOX_FC_KERNEL`     | yes             | none               | Path to the guest kernel                                       |
| `IP_SANDBOX_FC_ROOTFS`     | yes             | none               | Path to the read-only base ext4 image                          |
| `IP_SANDBOX_FC_WORKDIR`    | yes             | none               | Host directory for per-sandbox state                           |
| `IP_SANDBOX_FC_UID`        | with the jailer | none               | The jailer's unprivileged user id (not 0)                      |
| `IP_SANDBOX_FC_GID`        | with the jailer | none               | The jailer's unprivileged group id                             |
| `IP_SANDBOX_FC_USE_JAILER` | no              | `on`               | `off` starts `firecracker` directly (development only)         |
| `IP_SANDBOX_FC_BIN`        | no              | `firecracker`      | Program name or absolute path                                  |
| `IP_SANDBOX_FC_JAILER_BIN` | no              | `jailer`           | Program name or absolute path                                  |
| `IP_SANDBOX_FC_IMAGE_NAME` | no              | `firecracker-base` | The one image name this adapter offers (a recipe's `image`)    |
| `IP_SANDBOX_FC_HOST`       | no              | unset              | A host-access host to run the commands on; unset: the app host |

A copy-paste example:

```sh
IP_SANDBOX=firecracker
IP_SANDBOX_FC_KERNEL=/srv/example/fc/vmlinux
IP_SANDBOX_FC_ROOTFS=/srv/example/fc/base.ext4
IP_SANDBOX_FC_WORKDIR=/srv/example/fc/run
IP_SANDBOX_FC_UID=20000
IP_SANDBOX_FC_GID=20000
# Optional:
# IP_SANDBOX_FC_HOST=demo-web
# IP_SANDBOX_FC_IMAGE_NAME=firecracker-base
```

Every key is checked at start-up; an error names the key, the rule and this page.

## What each sandbox is

Under `<workdir>/<id>/` (the id is `ip-` and twelve hex digits) the adapter makes a directory
holding a marker file `infra-plane-sandbox`, a `pid` record and the VMM's files: a copy of the base
image (`cp --reflink=auto`), a scratch ext4 disk of the requested size, the Firecracker config and
the vsock socket. With the jailer on, those files live in the jail's root and are handed to the
jailer's user.

The config has the kernel with boot args `console=ttyS0 reboot=k panic=1 pci=off`, the base image
read-only as the root device, the scratch disk read-write, `vcpu_count` and `mem_size_mib` from the
open request, a vsock device with guest CID 3, and no network interfaces. Firecracker is started
detached with `--no-api --config-file`, and the app waits up to 10 seconds for the guest agent to
answer. Commands and files then travel over the vsock socket (`socat` with argv only) using the
agent's line protocol; every value is base64, so any bytes survive. Output of each stream is cut at
64 KiB, a file at 1 MiB, and every path must be inside `/work`. A command past its timeout is
stopped by the agent and reported as timed out; if the agent itself hangs the VM is killed and the
sandbox only accepts `close`.

Closing sends TERM to the recorded pid, KILL after 5 seconds, and removes the directory. The reaper
finds sandboxes left behind by the marker file.

## Verifying

- **Start-up check.** The app refuses to start, naming this page, when `/dev/kvm` is not usable,
  `firecracker` (or `jailer`, when on) does not run `--version`, `socat` is missing, or the kernel
  or base image cannot be read. Settings > Sandbox shows "firecracker <version>, jailer on|off".
- **A dry open.** From Settings > Sandbox open a sandbox and run a command, then close it.
- **A one-off ping.** With a sandbox open, on the host:

  ```sh
  printf 'CONNECT 5000\nPING\n' | socat -t 5 - UNIX-CONNECT:<workdir>/<id>/.../v.sock
  ```

  The answer is `OK <port>` then `READY`. With the jailer on, the socket is under
  `<workdir>/<id>/jail/firecracker/<id>/root/`; with it off, under `<workdir>/<id>/root/`.
