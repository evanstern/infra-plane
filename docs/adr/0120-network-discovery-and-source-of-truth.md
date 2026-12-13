---

number: 0120
title: Network discovery and source-of-truth sync are ports; scans and adoption are gated plans
date: 2026-12-13
status: Accepted
tags: [architecture, discovery, network, ports, gate]
---

# ADR-0120: Network discovery and source-of-truth sync are ports; scans and adoption are gated plans

## Context

Devices on the LAN that no known entity accounts for stay invisible (TASK-79). The product spec
gives them an Unadopted group, an Inbox kind "Unknown device found" and a Settings section for a
source of truth. Scanning a network sends traffic and can trip other people's security tools, so
consent and scope matter. Evan's rule: every integration is a port with pluggable adapters chosen
in config, nothing on by assumption. Evan picked the recommended option on all three decision cards on 2026-12-13 (06:09-06:10Z):
passive first with scans opt-in by plan, adopt into the catalog with ignore sticking, and a source-of-truth port with NetBox read-only first.

## Decision

1. **Discovery port** with `passive` and `scan` capabilities. Passive adapters read what connected
   systems already know: Pi-hole DHCP leases, hypervisor guest NICs, workload-runtime containers.
   The scan adapter runs a configured `nmap` binary. A fake serves tests and the demo.
2. **Consent and scope.** Passive discovery runs on the health interval once configured. An active
   scan runs only on a subnet in the configured allow list, under a maximum prefix size, and each
   run is a `network.scan` plan that only an operator approves.
3. **Adoption.** A device is `unknown`, `adopted` or `ignored`. Adopt is a `device.adopt` plan that
   writes a catalog entry through the service-catalog port (ADR-0028) and makes the device a
   `device` entity. Ignore is a `device.ignore` plan; an ignored device returns when its
   fingerprint (MAC and, once scanned, open ports) changes. Nothing is adopted automatically.
4. **Source-of-truth port**, read only: devices, their MACs and IPs, and prefixes. NetBox is the
   first adapter; a fake serves tests and the demo. Imported devices count as known and the source
   of truth wins on a device's name. Writing back is a later card.
5. Configuration lives in `IP_DISCOVERY_FILE`, schema-checked at start-up with errors naming
   `docs/discovery.md`. Unset means off.

## Consequences

- Most devices are found without sending any packet, because DHCP leases and the hypervisor
  already know them.
- An operator who wants open-port data or devices with static addresses approves scans per run.
- The catalog stays the one home for per-service facts; adopting a device enriches it.
- Nautobot, SNMP, LLDP, mDNS and ARP adapters fit the same ports later.
- A live scan, and reading a real Pi-hole or NetBox, need Evan's go-ahead (W5-OC-2).
