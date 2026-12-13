# Finding devices nothing accounts for (network discovery)

infra-plane knows the VMs, containers, hosts and services it manages. Anything else on the network
(a printer, a camera, a laptop on the guest VLAN) is invisible until discovery finds it. The design
is `specs/129-network-discovery/` and `docs/adr/0120-network-discovery-and-source-of-truth.md`.

What you get once it is configured:

- **Unknown device found** in the Inbox, under _When you can_, for each device no known entity
  accounts for. The item shows the MAC, address, hostname, vendor, open ports (once scanned) and
  which sources saw it.
- An **Unadopted** group in the Estate tree, and a page per device (`/estate/devices/<key>`).
- **Adopt** (a name, what it is for, an optional host) plans a `device.adopt`, which writes a
  catalog entry and marks the device known. **Ignore** (an optional reason) plans a `device.ignore`,
  which hides the device until its MAC or, once scanned, its open ports change; then it returns
  with the reason.
- A device not seen for `forgetDays` (default 30) is forgotten.
- Agents read devices with `list_discovered_devices` and can propose the plans
  (`plan_change` with `device.adopt`, `device.ignore` or `network.scan`); an operator approves, and
  only an operator applies a scan.

What counts as "known": a guest NIC of a VM the hypervisor lists, a container address a runtime
host reports, a host-access address, an A record of a DNS instance, an entry of the source of truth
(`docs/source-of-truth.md`), or a device already adopted.

## Consent and scope

**Passive discovery** reads what connected systems already know and sends nothing onto the network.
It runs on a timer once configured.

**A scan sends traffic** (a ping per address, then TCP connection attempts to the configured ports of
hosts that answer) and other people's security tools may notice it. So a scan is opt-in twice: a
subnet must be on the allow list in the file below, and every run is a `network.scan` plan that an
operator reads (subnet, probes, expected traffic) and approves. A subnet larger than `maxPrefix`
(default a /22) is refused. Scan only networks you own or have written permission to probe.

## Turn it on

| Variable                    | Value                                                                                     |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `IP_DISCOVERY_FILE`         | Path of the JSON file below. Checked at start-up; a problem names the file and this page. |
| `IP_DISCOVERY`              | `fake`: demo only; refused when `NODE_ENV=production` and together with the file.         |
| `IP_DISCOVERY_CONTROL_PORT` | Demo only (with `IP_DISCOVERY=fake`): a local port, `9511` in the demo compose file.      |

Unset: discovery is off, nothing is shown and `list_discovered_devices` is not offered.

## The file

```json
{
  "instances": [
    {
      "name": "lan-dhcp",
      "kind": "pihole-dhcp",
      "url": "https://pihole.example.internal",
      "passwordEnv": "PIHOLE_APP_PASSWORD",
      "caFile": "/etc/ip/pihole-ca.pem"
    },
    { "name": "vms", "kind": "hypervisor" },
    { "name": "containers", "kind": "runtime" },
    { "name": "scanner", "kind": "scan-nmap", "binary": "nmap", "timeoutSec": 300 }
  ],
  "scan": {
    "subnets": [{ "cidr": "192.0.2.0/24", "probes": ["ping", "tcp-top"], "instance": "scanner" }],
    "ports": [22, 80, 443, 8080],
    "maxPrefix": 22
  },
  "forgetDays": 30,
  "sourceOfTruth": {
    "kind": "netbox",
    "url": "https://netbox.example.internal",
    "tokenEnv": "NETBOX_TOKEN",
    "intervalMinutes": 15
  }
}
```

| Key             | Meaning                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `instances[]`   | Discovery instances, each with a unique lower-case `name` and a `kind` below.                                                            |
| `scan.subnets`  | The scan allow list. `probes` defaults to both; `instance` may be omitted when the file has exactly one scan instance.                   |
| `scan.ports`    | Ports a `tcp-top` probe tries (default 22, 80, 443, 8080). `scan.maxPrefix` is the smallest prefix length a scan may cover (default 22). |
| `forgetDays`    | Days after which a device not seen again is forgotten (default 30).                                                                      |
| `sourceOfTruth` | Optional; see `docs/source-of-truth.md`.                                                                                                 |

A secret is never written in the file: `passwordEnv` and `tokenEnv` name an environment variable
that must be set (start-up refuses otherwise, naming the variable and never its value). A scan
subnet and an instance name go in the file; real addresses stay in your deployment, not in the
repository.

## Pi-hole DHCP leases (`pihole-dhcp`)

Reads the DHCP leases of a Pi-hole v6 (`GET /api/dhcp/leases`): MAC, address and hostname.

- `url`: the Pi-hole's address. `passwordEnv`: the variable holding an **app password** (Pi-hole
  Settings, Web interface / API, Configure app password). A read-only credential is enough: infra-plane
  only reads leases. It opens a session for each read and closes it afterwards.
- `caFile` (a PEM to trust) or `insecureTls: true` for an https Pi-hole with its own certificate.
- Verify: Settings, Discovery and source of truth, **Refresh now**; the instance shows "last read" and,
  on failure, a word (`Unreachable`, `Forbidden`).

## Hypervisor guest NICs (`hypervisor`)

Reads the NICs of every VM the hypervisor port lists (Proxmox: the VM's `netN` config, and the guest
agent's addresses where it is running). It needs nothing beyond the hypervisor credential infra-plane
already has. These sightings are known by construction: a VM's NIC is not an unknown device, and its
value is mapping an address seen by another source to a VM.

## Container addresses (`runtime`)

Reads container addresses from the workload-runtime hosts that report them. Known by construction.
A runtime adapter reports addresses only if it implements the optional `addresses` method, so with
today's adapters this instance sees nothing; it is listed so the join is complete when one does.

## nmap scans (`scan-nmap`)

Runs `nmap` (the `binary` key, default `nmap` on the PATH) for a `network.scan` plan:
`-sn` for the `ping` probe, `-sT --open -p <ports>` for `tcp-top`. No raw sockets are needed, so it
runs unprivileged; it needs `nmap` installed on the host that runs infra-plane. `timeoutSec` bounds a
run.

- Rights: the ability to send ICMP and TCP from that host to the subnet. Nothing else.
- Verify: Settings, **Scan now** on a subnet opens the plan; read the expected traffic, approve and
  apply it; the plan's step says how many addresses answered.
