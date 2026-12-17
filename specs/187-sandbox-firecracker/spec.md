# Feature Specification: Sandbox — Firecracker microVM adapter

**Spec:** 187 · **Card:** TASK-209 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0136 and spec 181 (`SandboxPort`, contract suite, service, reaper), spec 186
(`SandboxHostRunner` in core, local and SSH runners), integration rules (adapters in config, doc
page per adapter, zod config naming the doc page, fake for tests).

## Outcome

On a bare-metal Linux host with KVM, each sandbox is a Firecracker microVM. It has its own kernel,
no network, and a throwaway copy of a prepared root filesystem. This is the closest match to "a
microVM per session".

## Decisions

- **D1. Adapter** `packages/sandbox-firecracker`, `IP_SANDBOX=firecracker`. It reaches the host
  through `SandboxHostRunner`. `IP_SANDBOX_FC_HOST` names a host-access entity; when it is unset the
  local runner is used. Keys:
  - `IP_SANDBOX_FC_BIN` (default `firecracker`) and `IP_SANDBOX_FC_JAILER_BIN` (default `jailer`).
  - `IP_SANDBOX_FC_USE_JAILER` (default `on`) and `IP_SANDBOX_FC_UID` / `IP_SANDBOX_FC_GID` (the
    jailer's unprivileged ids, required when jailer is on).
  - `IP_SANDBOX_FC_KERNEL` (path to the guest kernel) and `IP_SANDBOX_FC_ROOTFS` (path to the
    read-only base ext4 image). Both are required.
  - `IP_SANDBOX_FC_WORKDIR` (host directory for per-sandbox state, required).
  - `IP_SANDBOX_FC_IMAGE_NAME` (default `firecracker-base`). This is the single name
    `capabilities().images` reports.
  - `capabilities().network` is `"none"`.
- **D2. Open.**
  - Create `<workdir>/<id>/`.
  - Copy the base rootfs (`cp --reflink=auto`).
  - Create a scratch ext4 disk of `diskMb` (`truncate` + `mkfs.ext4 -q`), mounted in the guest at
    `/work`.
  - Write a Firecracker config JSON: kernel, boot args `console=ttyS0 reboot=k panic=1 pci=off`,
    the rootfs read-only, scratch read-write, `vcpu_count`=cpu, `mem_size_mib`=memoryMb, a vsock
    device with guest CID 3 and its UDS in the sandbox dir, and no network interfaces.
  - Start it detached under jailer (or firecracker directly when jailer is off) with
    `--config-file` and `--no-api`. Record the pid in the sandbox dir.
  - Wait up to 10 s for the guest agent's ready reply.
  - Mark the sandbox with a `infra-plane-sandbox` file in its directory; this is how
    `listLeftovers` finds it.
- **D3. Guest agent and protocol.** The repo ships `packages/sandbox-firecracker/guest/`:
  - `ip-agent.sh`, a POSIX sh agent started at boot, listening on vsock port 5000 through
    `socat VSOCK-LISTEN:5000,fork EXEC:...`.
  - `build-rootfs.sh`, which builds the base ext4 from an OCI image export plus the agent, socat
    and an init hook. It is documented and run by the operator, never by the app.

  The protocol is line-based and uses base64 for every value:
  - `EXEC <timeoutSec> <cwd-b64> <argc>`, then argc arg lines, then `ENV <n>` with n `K=V` lines,
    then `STDIN <b64>`.
  - The reply is `EXIT <code> <timedOut 0|1>`, then `STDOUT <b64>` and `STDERR <b64>`.
  - `PUT <path-b64> <mode> <b64>` and `GET <path-b64>` (reply `FILE <b64>` or `ERR <msg-b64>`).
  - `PING` (reply `READY`).

  The host side talks to the vsock UDS with `socat - UNIX-CONNECT:<uds>` after sending the
  Firecracker `CONNECT 5000` line, through the runner with argv only. Caps on the host side are 64
  KiB per stream and 1 MiB per file. Paths are confined to `/work`.
- **D4. Close and leftovers.**
  - `close` kills the recorded pid (TERM, then KILL after 5 s) and removes the sandbox dir.
  - `listLeftovers` lists sandbox dirs that have the marker file.
- **D5. Start-up check.**
  - The runner checks that `/dev/kvm` is accessible to the configured user, that the binaries run
    (`--version`), and that the kernel and rootfs paths exist.
  - Any failure names `docs/sandbox/firecracker.md`.
  - Settings' Sandbox row shows the Firecracker version and whether jailer is on.
- **D6. Tests.**
  - The contract suite runs against the adapter with a scripted fake runner that emulates the host
    commands and the agent protocol.
  - Unit tests cover the config JSON, which is asserted exactly, and protocol encode/decode with
    odd bytes (newlines, quotes, non-UTF-8).
  - They also cover the timeout, caps, path confinement and close cleanup.
  - The agent script gets a shell test that runs it with a pipe in place of vsock, where `sh` and
    `base64` exist in CI.
  - No KVM is used in CI.
- **D7. Docs.** Add `docs/sandbox/firecracker.md`, covering:
  - host requirements: x86_64 or aarch64 bare metal or nested virtualisation with KVM, `/dev/kvm`
    permissions, firecracker and jailer releases, and socat
  - building the kernel and rootfs with `build-rootfs.sh`
  - the keys, with a copy-paste example
  - how to verify: start-up check, then a dry open from Settings, or a documented one-off `PING`

  Also update the sandbox README adapter table and the runtime layer page. Use placeholders only.

## Success criteria

- **SC1.** The sandbox contract suite passes against the Firecracker adapter. (AC #1)
- **SC2.** `docs/sandbox/firecracker.md` explains host requirements and setup, and start-up
  refuses a host without KVM or binaries, naming that page. (AC #2)

## Out of scope

Network allow-lists for microVMs; snapshots and restore for faster boot; running Firecracker
inside the app's container.
