# The container sandbox adapter (gVisor)

`IP_SANDBOX=container` runs each sandbox as a short-lived container under
[gVisor](https://gvisor.dev) (`runsc`) on Podman or Docker, on the app's own host or on a host
reached through host access. gVisor puts a user-space kernel between the check and the host, which
isolates more than a plain container and needs no hypervisor. Read [README.md](README.md) first.

> Do not point infra-plane at a real host until the operator has said so. Development and tests
> use a scripted fake CLI. This page uses placeholders (`demo-web`, `example.internal`); put real
> values in deployment configuration only.

## What it needs

- `podman` or `docker` on the host that runs the containers.
- gVisor installed and registered as the `runsc` runtime (below).
- The check images pulled on that host ahead of time. By default nothing is pulled when a sandbox
  opens.
- Optional: a host-access host with a **drill** account that may run the CLI, when the containers
  run somewhere other than the app's own host.

## Installing gVisor and registering `runsc`

Follow the gVisor documentation: [installation](https://gvisor.dev/docs/user_guide/install/),
[Docker quick start](https://gvisor.dev/docs/user_guide/quick_start/docker/) and
[Podman](https://gvisor.dev/docs/user_guide/containerd/quick_start/) notes. In short:

- **Docker.** Install `runsc`, then run `runsc install` (or add it to `/etc/docker/daemon.json`
  under `runtimes`) and restart the daemon. `docker info --format '{{json .Runtimes}}'` must list
  `runsc`.
- **Podman.** Install `runsc` and add it under `[engine.runtimes]` in `containers.conf`, for
  example `runsc = ["/usr/local/bin/runsc"]`. Rootless Podman works with `runsc` when the host is set
  up for it; that setup is not automated here.

## Settings

| Variable                                 | Needed | Default          | Meaning                                                                                               |
| ---------------------------------------- | ------ | ---------------- | ----------------------------------------------------------------------------------------------------- |
| `IP_SANDBOX_CONTAINER_CLI`               | yes    | none             | `podman` or `docker`, or a path to either                                                             |
| `IP_SANDBOX_CONTAINER_IMAGES`            | yes    | none             | Comma list of image references that may be opened; any other is refused (`sandbox.image_not_allowed`) |
| `IP_SANDBOX_CONTAINER_RUNTIME`           | no     | `runsc`          | The OCI runtime name                                                                                  |
| `IP_SANDBOX_CONTAINER_ALLOW_UNSANDBOXED` | no     | `off`            | `on` allows a runtime other than `runsc` (for example `runc`); Settings then shows "no gVisor"        |
| `IP_SANDBOX_CONTAINER_PULL`              | no     | `never`          | `never` or `missing`: whether opening a sandbox may pull an image                                     |
| `IP_SANDBOX_CONTAINER_KEEPALIVE`         | no     | `sleep infinity` | The command that keeps the container alive, for images without `sleep`                                |
| `IP_SANDBOX_CONTAINER_VERIFY`            | no     | `on`             | `on` opens a probe sandbox at start-up and checks for gVisor                                          |
| `IP_SANDBOX_CONTAINER_HOST`              | no     | unset            | A host-access host to run the CLI on over SSH; unset runs it on the app's own host                    |

A copy-paste example:

```sh
IP_SANDBOX=container
IP_SANDBOX_CONTAINER_CLI=podman
IP_SANDBOX_CONTAINER_IMAGES=registry.example.internal/check-tools@sha256:0000000000000000000000000000000000000000000000000000000000000000
# Optional:
# IP_SANDBOX_CONTAINER_HOST=demo-web
# IP_SANDBOX_CONTAINER_PULL=never
```

Start-up refuses with an error naming this page when the CLI cannot be reached, `runsc` is not
registered, or a runtime other than `runsc` is set without `IP_SANDBOX_CONTAINER_ALLOW_UNSANDBOXED=on`.

## What each sandbox is

Each sandbox is one container started like this (limits come from the open request):

```text
<cli> run -d --name <id> --pull never --runtime runsc --network none --read-only --cap-drop ALL
  --security-opt no-new-privileges --pids-limit 256 --user 65534:65534
  --cpus <cpu> --memory <memoryMb>m --tmpfs /work:rw,size=<diskMb>m,mode=1777
  --label infra-plane.sandbox=1 --label infra-plane.sandbox.id=<id>
  <image> sleep infinity
```

No network (an allow-list network is not offered by this adapter), a read-only root, no
capabilities, an unprivileged user, and a writable `/work` that lives in memory. Files and working
directories are confined to `/work`. Output of each exec stream is capped at 64 KiB and a file read
at 1 MiB. A command that runs past its timeout stops the container, which the reaper then removes.
The adapter only acts on ids it generated (`ip-` and twelve hex digits), so it cannot touch any other
container. Leftovers are found by the `infra-plane.sandbox=1` label.

## Preparing an allowed check image

Build or choose an image that holds the tools your recipes run (for example a compose or terraform
tool image), pin it by digest, pull it on the container host, and list that exact reference in
`IP_SANDBOX_CONTAINER_IMAGES`:

```sh
podman pull registry.example.internal/check-tools@sha256:0000000000000000000000000000000000000000000000000000000000000000
```

The recipe's `image` must equal an allowed reference. The image needs `dmesg` for the verify probe
and a `sleep` that accepts `infinity` (or set `IP_SANDBOX_CONTAINER_KEEPALIVE`). The first image on
the list is the one the probe uses.

## Verifying that gVisor is in use

- **At start-up.** With `IP_SANDBOX_CONTAINER_VERIFY=on` the app opens a probe sandbox, runs `dmesg`
  and requires "gVisor" in the output, then closes it. Without gVisor it refuses to start, unless
  unsandboxed use is allowed. Settings > Sandbox shows the CLI, the runtime and the last verify
  result (for example "podman, runsc, verified gVisor at ...").
- **By hand.** On the container host:

  ```sh
  podman run --rm --runtime runsc registry.example.internal/check-tools@sha256:0000000000000000000000000000000000000000000000000000000000000000 dmesg
  ```

  The output starts with gVisor's own boot lines (for example `Starting gVisor...`). A plain
  container prints the host kernel's log, or is refused, instead.
