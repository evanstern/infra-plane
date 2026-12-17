# Sandboxes: a throwaway place to run checks

A sandbox is a short-lived, resource-limited container that infra-plane opens to run a check on a
configuration before a plan offers it. The first job is the config check: a stack deploy, an IaC
plan or a proxy route change is rendered or read, a recipe runs in a sandbox (for example
`docker compose config -q`), and the result shows on the plan as "Checked in a sandbox: passed" or
"failed". The decisions are in ADR-0136; the design is `specs/181-sandbox-port/`.

## Closed by default

- `IP_SANDBOX` unset: nothing runs, no check is added to any plan, and Settings > Sandbox says it
  is off.
- A sandbox has no credentials and, by default, no network. A network allow-list is only offered
  where the adapter can enforce it.
- The command is always an argument list, never a shell string. Environment names that look like
  secrets are refused. Files put into a sandbox have secret-looking assignments redacted first.
- Exec output goes through the guard (stage `tool_result`, origin tool `sandbox`) before it is
  stored or shown. A blocked output is replaced by the guard's reasons. Excerpts are capped at 4 KiB.
- Every open, exec and close is audited (argv, exit code, timing; never output beyond the excerpt).
- A failed check is evidence on the plan, not a failed plan. A sandbox that cannot open gives a
  failed check marked "Not checked in a sandbox".

## Settings

| Variable                      | Default | Meaning                                                                           |
| ----------------------------- | ------- | --------------------------------------------------------------------------------- |
| `IP_SANDBOX`                  | unset   | `fake` (demo, refused in production), `proxmox-lxc`, `container` or `firecracker` |
| `IP_SANDBOX_MAX_OPEN`         | 2       | Most sandboxes open at once                                                       |
| `IP_SANDBOX_CPU`              | 1       | Default cores                                                                     |
| `IP_SANDBOX_MEMORY_MB`        | 512     | Default memory                                                                    |
| `IP_SANDBOX_DISK_MB`          | 2048    | Default disk                                                                      |
| `IP_SANDBOX_IDLE_SEC`         | 600     | Idle time before the reaper closes it                                             |
| `IP_SANDBOX_EXEC_TIMEOUT_SEC` | 60      | Longest one exec may run                                                          |
| `IP_SANDBOX_CHECKS_FILE`      | unset   | YAML file of check recipes (below)                                                |

The adapter keys are in [fake.md](fake.md), [proxmox-lxc.md](proxmox-lxc.md) and
[container.md](container.md) (podman or docker with gVisor) and [firecracker.md](firecracker.md)
(a microVM per sandbox, needs KVM). Every setting is
checked at start-up; an error names the page for the adapter.

## Policy

Opening a sandbox is the Cedar action `sandbox.open` in the `change` group. The base policy allows
operators and the app's own check job within the defaults, and denies agents. Because a Cedar
`forbid` always wins, "denied unless a policy allows" is a second action,
`sandbox.open.elevated`, outside every group: it is checked for an agent, for limits above the
defaults, and for any network other than none. No base policy permits it. To allow a named agent:

```cedar
permit (
  principal == Agent::"example-agent",
  action == Action::"sandbox.open.elevated",
  resource
);
```

Closing is an ordinary change: an operator closes from Settings > Sandbox; agents cannot.

## The reaper

A tick every five minutes closes sandboxes idle past `IP_SANDBOX_IDLE_SEC` and any sandbox the
adapter reports as ours with no open record (audited as `sandbox.reaped`). It also runs once at
start-up and retries any close that failed. A close that keeps failing leaves an Inbox item,
`sandbox.leftover`, that names the sandbox and links to Settings > Sandbox.

## Check recipes

`IP_SANDBOX_CHECKS_FILE` points to a YAML file. No recipe for a family means no check for it.

```yaml
recipes:
  # A compose stack: validate the declared file.
  - id: compose
    applies: { family: stack }
    image: check-tools
    files: declared
    workdir: /work
    argv: [docker, compose, config, -q]

  # Terraform: two steps, the second only runs when the first passes.
  - id: terraform
    applies: { family: iac, runner: terraform }
    image: check-tools
    files: rendered
    workdir: /work
    argv: [terraform, init, -backend=false]
    then:
      - argv: [terraform, validate]

  # A Traefik dynamic file: a YAML syntax check.
  - id: traefik
    applies: { family: proxy, runner: traefik }
    image: check-tools
    files: rendered
    workdir: /work
    argv: [yamllint, -d, relaxed, .]

  # nginx.
  - id: nginx
    applies: { family: proxy, runner: nginx }
    image: check-tools
    files: rendered
    workdir: /work
    argv: [nginx, -t, -c, /work/nginx.conf]
    timeoutSec: 20
```

The image is whatever the adapter understands: for the fake it is a label, for Proxmox LXC it is
documented in [proxmox-lxc.md](proxmox-lxc.md), and for the container adapter it is an image
reference that must be on `IP_SANDBOX_CONTAINER_IMAGES` ([container.md](container.md)), and for
Firecracker it is the single name `IP_SANDBOX_FC_IMAGE_NAME` ([firecracker.md](firecracker.md)).
