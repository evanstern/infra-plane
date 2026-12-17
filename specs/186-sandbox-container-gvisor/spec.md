# Feature Specification: Sandbox — container adapter with gVisor

**Spec:** 186 · **Card:** TASK-208 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0136 and spec 181 (`SandboxPort`, contract suite, service, reaper, check recipes,
`SandboxHostRunner` in `packages/sandbox-proxmox-lxc`), integration rules (no assumed runtime or
vendor; adapters chosen in config; a doc page per adapter with keys, a copy-paste example and how to
verify; zod config with doc-page errors; a fake for tests).

## Outcome

Sandboxes can run as short-lived containers under gVisor (`runsc`) on Podman or Docker, on the app's
own host or on a host reached over the existing host-access SSH path. This gives stronger isolation
than a plain container, with no hypervisor needed.

## Decisions

- **D1. Shared runner.** `SandboxHostRunner` (argv list, optional text stdin, timeout, capped output)
  moves to `packages/core/src/ports/sandbox.ts`, and proxmox-lxc imports it from there with no
  behavior change. The server gains a **local** runner (`node:child_process` `execFile`, never a
  shell) beside the existing SSH one. `IP_SANDBOX_CONTAINER_HOST` names a host-access entity, and
  when it is unset the local runner is used.
- **D2. Adapter** `packages/sandbox-container`, `IP_SANDBOX=container`. Keys:
  - `IP_SANDBOX_CONTAINER_CLI`: `podman` or `docker`, required, no default. A path is also accepted
    for the binary.
  - `IP_SANDBOX_CONTAINER_RUNTIME`: default `runsc`.
  - `IP_SANDBOX_CONTAINER_ALLOW_UNSANDBOXED`: default `off`. Any runtime other than `runsc` (for
    example `runc`) is refused unless this is `on`. When it is on, Settings and the open record show
    "no gVisor".
  - `IP_SANDBOX_CONTAINER_IMAGES`: a comma list of allowed image references, required. It is
    `capabilities().images`. Opening any other image is refused with `sandbox.image_not_allowed`.
    An existing or new code may be used, and it goes in the shared error codes.
  - `IP_SANDBOX_CONTAINER_PULL`: `never` or `missing`, default `never`. Images are pulled
    out of band by default.
- **D3. Open.** Run `<cli> run -d` with these flags:
  - `--runtime <runtime> --network none --read-only --cap-drop ALL`
  - `--security-opt no-new-privileges --pids-limit 256 --user 65534:65534`
  - `--cpus <cpu> --memory <memoryMb>m`
  - `--tmpfs /work:rw,size=<diskMb>m,mode=1777`
  - `--label infra-plane.sandbox=1 --label infra-plane.sandbox.id=<id>`
  - the image, then a keep-alive argv (`sleep infinity`, configurable with
    `IP_SANDBOX_CONTAINER_KEEPALIVE` for images without `sleep`)

  `capabilities().network` is `"none"`, so an allow-list open is refused. Allow-list networking is
  out of scope here. The workdir is `/work`.
- **D4. Exec and files.**
  - `exec` runs `<cli> exec -i [-w cwd] [-e K=V…] <id> argv…` with stdin passed through. The
    adapter caps stdout and stderr at 64 KiB and enforces the timeout. On timeout it runs `<cli> kill`
    and marks the sandbox for close.
  - `putFile` streams a single-entry tar, built in code, into `<cli> cp - <id>:<dir>`.
  - `getFile` reads `<cli> cp <id>:<path> -` and unpacks the one entry, capped at 1 MiB.
  - Paths are confined to `/work`, and `..` is refused.
- **D5. Close and leftovers.**
  - `close` runs `<cli> rm -f <id>`.
  - `listLeftovers` runs `<cli> ps -a --filter label=infra-plane.sandbox=1 --format` with a JSON
    or template the adapter parses, for both CLIs.
- **D6. Start-up and verify.**
  - Start-up runs `<cli> info` with a format and checks the runtime is registered. If it isn't, it
    refuses with an error naming `docs/sandbox/container.md`.
  - When `IP_SANDBOX_CONTAINER_VERIFY=on` (default `on`), start-up also opens a probe sandbox and
    runs `dmesg`. The output must contain "gVisor", unless unsandboxed is allowed. The probe is then
    closed.
  - Settings' Sandbox row shows the CLI, the runtime and the last verify result.
- **D7. Tests.**
  - The contract suite runs against the adapter with a scripted fake runner that emulates the CLI's
    argv and outputs for both podman and docker.
  - Unit tests cover the flags in D3, which are asserted exactly, plus path confinement, tar
    round-trip, output caps, timeout kill, the runtime refusal and the verify check.
  - No real container runtime is used in CI.
- **D8. Docs.** Add `docs/sandbox/container.md`, covering:
  - installing gVisor and registering `runsc` with Podman and with Docker (links to the gVisor docs)
  - the keys, with a copy-paste example
  - preparing an allowed check image (for example a compose or terraform tool image pinned by digest)
  - how to verify that gVisor is in use: the start-up verify, plus a manual `<cli> run --rm --runtime
    runsc <image> dmesg` showing the gVisor banner

  Also update the sandbox README adapter table and the runtime layer page. Use placeholders only.

## Success criteria

- **SC1.** The sandbox contract suite passes against the container adapter for both CLI dialects.
  (AC #1)
- **SC2.** `docs/sandbox/container.md` explains setup and how to verify gVisor is in use. Start-up
  refuses a missing `runsc`, and refuses `runc` unless unsandboxed is explicitly allowed. (AC #2)
- **SC3.** proxmox-lxc tests still pass after the runner move.

## Out of scope

Allow-list networking for containers; Kubernetes; rootless setup automation.
