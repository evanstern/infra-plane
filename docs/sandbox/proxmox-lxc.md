# The Proxmox LXC sandbox adapter

`IP_SANDBOX=proxmox-lxc` clones an unprivileged LXC container from a template, runs commands in it
through the node's `pct` tool, and destroys it when closed. Read [README.md](README.md) first.

> Do not point infra-plane at a real node until the operator has said so. Development and tests
> use the Proxmox API fakes and a fake host runner. This page uses placeholders (`pve-demo`,
> `example.internal`, ids 9000-9009); put real values in deployment configuration only.

## What it needs

- `IP_HYPERVISOR=proxmox` with its usual settings (`IP_PVE_URL` and the token): the adapter reuses
  that API client.
- Host access (`IP_HYGIENE`) with a **drill** account on the node's host. The account must be able
  to run `pct exec`, `pct push` and `pct pull` and the base64 tool (for example through a narrow
  sudo rule). The adapter runs these as argument lists; the runner quotes each element.
- A template container.

| Variable                        | Needed | Meaning                                                                  |
| ------------------------------- | ------ | ------------------------------------------------------------------------ |
| `IP_SANDBOX_PROXMOX_TEMPLATE`   | yes    | vmid of the template, outside the range                                  |
| `IP_SANDBOX_PROXMOX_NODE`       | yes    | The node, such as `pve-demo`                                             |
| `IP_SANDBOX_PROXMOX_VMID_RANGE` | yes    | First and last id the adapter may use, such as `9000-9009` (at most 100) |
| `IP_SANDBOX_PROXMOX_HOST`       | yes    | The host-access host that has the drill account                          |
| `IP_SANDBOX_PROXMOX_BRIDGE`     | no     | A bridge for the allow-list network; without it only network none        |
| `IP_SANDBOX_PROXMOX_STORAGE`    | no     | Storage for the clone                                                    |

## Preparing the template

1. Create an unprivileged container from a plain distribution image on `pve-demo`.
2. Install the check tools your recipes use (for example `docker` CLI with the compose plugin,
   `terraform`, `yamllint`, `nginx`). The container has no network when sandboxes run, so install
   everything now.
3. Create the working directory your recipes use (`/work`).
4. Convert it to a template. Its vmid goes in `IP_SANDBOX_PROXMOX_TEMPLATE`; the recipe `image`
   is a label for it.

Each sandbox is a clone with no network device (or one device on the bridge with a default-drop
firewall), cores and memory from the limits, swap 0, the rootfs resized to the disk limit, and the
tag `infra-plane-sandbox`. The adapter checks the tag and the range before every operation, so it
cannot touch any other container, and a clone that fails to set up is destroyed.

## Checking it with a dry open

Set the variables, start infra-plane and open Settings > Sandbox: the row shows the adapter and
`0 open of 2`. Start-up fails with a message naming this page when the hypervisor, host access or
the drill account is missing. Run a plan with a recipe; the plan's Checks tab shows the result and
the Sandboxes list shows the container while it is open. If a container is left behind, the reaper
closes it within five minutes.
