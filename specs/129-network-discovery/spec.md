# Spec 129: Network discovery and source-of-truth sync (TASK-79)

**Status:** ready · **Task:** TASK-79 · **ADR:** ADR-0120 (Proposed until Evan answers)
**Operator picks:** three W5-OC-1 cards posted 2026-12-13; built on the recommended options
(passive first with opt-in scans by plan; adopt into the catalog, ignore sticks until the device
changes; source-of-truth port with NetBox read-only first). A different answer is a follow-up
before this PR merges if it changes an accepted ADR (W5-OC-1).

## Why

Devices and services on the LAN that infra-plane does not know about stay invisible: a new
appliance, a forgotten Pi, a container on a host nobody declared. The product spec gives them an
"Unadopted" group in the estate tree, an Inbox item kind "Unknown device found" (When you can,
Adopt or ignore) and a Settings section for source-of-truth sync (SPEC.md 5.5, 6.2, 14.6).
Evan's rule holds: every integration is a port with several adapters chosen in config, a fake for
tests and the demo, and a docs page per adapter.

## User stories

1. **Unknown devices appear (P1).** Discovery runs on the health interval and lists devices it
   sees that no known entity accounts for: a MAC/IP pair with optional hostname, vendor (from
   the MAC prefix when the adapter gives one), first seen, last seen, and which discovery source
   saw it. Each new one is an Inbox item "Unknown device found" under When you can.
2. **Adopt or ignore (P1).** From the Inbox item or the Unadopted group, the operator adopts a
   device (a name, a purpose, optional placement) or ignores it (with an optional reason).
   Adopt writes a catalog entry through the service-catalog port (spec 046) with placement
   `{ host: <name> }`, and the device becomes a known `device` entity. Ignore hides it until its
   fingerprint (MAC, plus the set of open ports when a scan has seen them) changes; then it comes
   back as a new item saying what changed.
3. **Active scan by plan (P2).** For subnets the operator lists, "Scan now" makes a plan
   `network.scan` (preview: the subnet, the probe kinds, the expected traffic). Only an operator
   approves; apply runs the scan adapter and merges its findings. Nothing scans without a plan.
4. **Source-of-truth import (P2).** With a source of truth configured, its devices and IP
   addresses count as known (they never raise "Unknown device"), and Settings shows the last
   import (time, counts, errors). The source of truth wins over discovery for a device's name.
   Read only: nothing is written to the source of truth.
5. **Agents can read (P3).** `list_discovered_devices` (read, default tool set) returns unknown,
   adopted and ignored devices with their sources; `network.scan`, `device.adopt` and
   `device.ignore` can be planned with `plan_change`.

## Requirements

- **R1. Discovery port.** `packages/core/src/ports/discovery.ts`: one object per configured
  instance, kind `pihole-dhcp` | `hypervisor` | `runtime` | `scan-nmap` | `fake` | later others,
  capabilities `{ passive: boolean, scan: boolean }`. `observe(deadline)` returns sightings
  `{ mac: string | null, ip: string | null, hostname: string | null, vendor: string | null,
  ports?: number[], seenAt: Date, source: string }`. Scan adapters also implement
  `scan(subnet, probes, deadline)` (probes: `ping` | `tcp-top` with a configured port list).
  PortError codes as the other ports; no credential or secret in any message. Contract suite.
- **R2. Passive adapters.**
  - `pihole-dhcp` (`packages/discovery-pihole`): Pi-hole v6 API, reusing the dns-pihole session
    logic (POST /api/auth, X-FTL-SID; share code by extracting a small client if needed), reads
    `GET /api/dhcp/leases`. Config: URL, app password by secret reference (never a value in the
    repo), CA file / insecure TLS like dns-pihole.
  - `hypervisor`: guest NICs from the hypervisor port. Add a `guestNics` capability to the
    hypervisor port (Proxmox: MACs from each VM's `netN` config, IPs from the guest agent's
    `network-get-interfaces` when the agent answers) and the fake. These MACs are known by
    construction (they belong to a VM); their value is mapping IPs seen elsewhere to VMs.
  - `runtime`: container IPs/MACs from the workload-runtime port where it reports them
    (known by construction, same purpose).
- **R3. Scan adapter.** `scan-nmap` (`packages/discovery-nmap`): runs a configurable `nmap`
  binary (`-sn` for ping, `-sS`/`-sT` top ports for tcp) and parses its XML output. No nmap in
  tests: tests use recorded XML fixtures and an injected runner. The adapter refuses a subnet not
  in its configured allow list (`Forbidden`) and any subnet larger than /22 unless configured.
- **R4. Known-device join.** A sighting is known when its MAC or IP matches: a hypervisor guest
  NIC, a runtime container, a host in host access (spec 064, by address), a catalog entry's
  placement host resolved through DNS records where available, an adopted device, or a
  source-of-truth device/IP. Everything else is unknown. Ignored devices are kept with their
  fingerprint; a changed fingerprint re-raises.
- **R5. Records.** A discovery service in core (`packages/core/src/app/discovery/`) keeps device
  records (MAC-keyed, IP-only when no MAC) in the record store with state `unknown` | `adopted` |
  `ignored`, first/last seen, sources, fingerprint, and the adoption/ignore actor and reason.
  Postgres and memory stores both. Sightings older than `IP_DISCOVERY_FORGET_DAYS` (default 30)
  for unknown devices drop them (an Inbox item resolves).
- **R6. Inbox and tree.** Inbox item kind `device.unknown` registered through the item-kind
  registry (one entry + evidence component), urgency When you can, actions Adopt and Ignore.
  Estate tree: an "Unadopted" group listing unknown devices; adopted devices show as entity kind
  `device` (register it in entity tabs with an Overview tab: identity, sources, first/last seen,
  catalog link). Timeline events `device.found`, `device.adopted`, `device.ignored`,
  `network.scanned`.
- **R7. Gate.** Plan actions appended last to `PLAN_ACTIONS`, in this order: `network.scan`,
  `device.adopt`, `device.ignore`; gate family `discovery`. `network.scan` is operator-only apply,
  fingerprint = subnet + probes + adapter instance. `device.adopt` writes the catalog entry
  (catalog put; a Conflict refuses and re-plans) and marks the record adopted; `device.ignore`
  marks it ignored. Adopt and ignore are ordinary changes (operator approves; the Inbox buttons
  plan and open the plan, as Renew does in spec 111). Authorization (ADR-0100): map the new routes
  in `resourceOfPath` and the plan targets in `planResourceKey` (device → its own resource key,
  scan → estate-wide). Audit rows carry `kind` (change for applies, read for lists).
- **R8. Source-of-truth port.** `packages/core/src/ports/source-of-truth.ts`: `importInventory(
  deadline)` returns devices `{ name, macs: string[], ips: string[], role: string | null,
  site: string | null, ref: string }` and prefixes `{ cidr, description }`. Adapters: `netbox`
  (`packages/sot-netbox`, REST `GET /api/dcim/devices/`, `/api/virtualization/virtual-machines/`,
  `/api/ipam/ip-addresses/`, `/api/dcim/interfaces/` with token auth `Authorization: Token <t>`,
  paginated with `limit`/`offset`, token by secret reference) and `fake`. Read only; no write
  methods on the port in this spec. Imported on its own interval (default 15 min) and on "Import
  now" (a read, no plan).
- **R9. Config.** `IP_DISCOVERY_FILE` (JSON, schema-checked at start-up with errors naming
  `docs/discovery.md`): discovery instances (kind + per-kind settings), scan allow list (subnets,
  probes, port list, max prefix), forget days; source-of-truth instance (kind + settings +
  interval). Unset: discovery off. The demo turns on `fake` discovery (two unknown devices, one
  ignored whose fingerprint changes on a control call, one passive sighting that matches a VM)
  and `fake` source of truth (one device that makes a sighting known). A demo control port for
  the fake: take the next free one after 9510 (check e2e/ and apps/server for used ports).
- **R10. Operations.** `list_discovered_devices` (read, default tool set); plan kinds available to
  `plan_change`; MCP goldens regenerated.
- **R11. Web.** Settings section "Discovery and source of truth": instances, last observe/import
  per instance with errors, scan subnets with "Scan now" (opens the plan), "Import now". Estate
  tree Unadopted group; device entity Overview; Inbox evidence for `device.unknown` with Adopt
  (form: name, purpose, optional placement, prefilled from hostname) and Ignore (optional reason).
  Add new page routes to `APP_PAGE_PATTERNS` (packages/contracts/src/app-pages.ts).
- **R12. Docs.** `docs/discovery.md` (one section per adapter: config keys, copy-paste example
  with placeholders, the rights it needs, how to verify; consent note: scans send traffic, are
  opt-in per subnet and each run is approved), `docs/source-of-truth.md` (NetBox: token rights =
  read-only token; example; verify), `docs/deploy.md` rows. ADR-0120 records the design and the
  three picks.

## Success criteria

- **SC1.** Adapter tests: Pi-hole leases parsed (fixture server, session auth); Proxmox guest NICs
  from VM config and agent fixture; nmap XML fixtures parsed; allow list and max prefix refuse;
  NetBox pagination and field mapping against a fixture server. Contract suites pass for every
  adapter.
- **SC2.** Service tests: join marks VM/runtime/host-access/catalog/SoT matches known; unknown
  raises one Inbox item; ignore hides; a changed fingerprint re-raises; forget drops after N days
  (injected clock); adopt writes the catalog and marks adopted; catalog Conflict refuses.
- **SC3.** Gate tests: three actions plan; scan is operator-only; stale fingerprint refuses.
- **SC4.** e2e on the demo: the Inbox shows an Unknown device item; Adopt (plan, approve, apply)
  moves it to a device entity with a catalog link; Ignore hides another; the Unadopted group
  updates; Settings shows the fake source of truth's last import. e2e-created state must not
  break other walks (unique names; nothing on node-a).
- **SC5.** No live run: a real LAN scan, and reading Evan's Pi-hole or a NetBox, need Evan's
  go-ahead (W5-OC-2).

## Out of scope

Writing to the source of truth (a later card, by plan); Nautobot (a later adapter); SNMP, LLDP,
mDNS and ARP-from-host adapters (later adapters on the same port); auto-adopting anything.
