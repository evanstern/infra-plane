---

number: 0093
title: Hypervisor host housekeeping is its own port; the update-list refresh is a gated plan
date: 2026-12-12
status: Accepted
tags: [architecture, health, hypervisor, ports, gate]
---

# ADR-0093: Hypervisor host housekeeping is its own port; the update-list refresh is a gated plan

## Context

Hypervisor hosts have chores the app does not see: pending updates, disk health and firewall state
(TASK-110). Proxmox serves them through its API. Host hygiene (spec 048) collects similar facts
over SSH for guest hosts. Evan picked, on 2026-12-12, reading through the API with the update-list
refresh as an approved plan, and no installs.

## Decision

1. A new `host-housekeeping` port with capability flags for updates, disks, firewall and the
   refresh. Proxmox is the first adapter, through the configured connection; a fake serves the
   demo and tests.
2. Its facts reach the health view as a check source, so alert routing handles failing disks like
   any check. Thresholds (wearout, security-update grace) are configuration.
3. The refresh is plan action `node.updates.refresh` in a `housekeeping` gate family; only the
   operator applies it. Installing updates and firewall changes stay out.

## Consequences

- The read token needs `Sys.Audit`; `Sys.Modify` only where the refresh plan is used.
- Another hypervisor, or an SSH adapter for bare hosts, can implement the same port later.
- Host hygiene and housekeeping can both report a host; they use separate check ids.
