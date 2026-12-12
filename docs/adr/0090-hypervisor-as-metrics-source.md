---

number: 0090
title: The hypervisor is a health metrics source; history stays on the hypervisor port
date: 2026-12-12
status: Proposed
tags: [architecture, health, metrics, hypervisor, ports]
---

# ADR-0090: The hypervisor is a health metrics source; history stays on the hypervisor port

## Context

Health load comes from the metrics-source port (ADR-0027), whose only real adapter is Beszel and
needs an agent per host. The hypervisor port already serves VM history (`vmMetrics`, ADR-0034,
spec 062). Proxmox reports current CPU, memory and disk for every node and VM in one call and keeps
node history too (TASK-107). Evan's rule: every integration is a port with adapters, chosen in
config, with no vendor assumed.

## Decision

1. **Current load is a hypervisor capability.** The hypervisor port gains an optional `load`
   capability (`currentLoad`), one sample per node and VM, each naming its entity.
2. **One generic metrics adapter over it.** `metrics-hypervisor` adapts any hypervisor with `load`
   to the metrics-source port, so the health view treats it like Beszel. A health source of kind
   `hypervisor` names no URL or credential: it reads through the hypervisor already configured.
3. **Samples may name their entity.** `HostSample.entity` lets a source that knows the entity skip
   the placement rules.
4. **History stays on the hypervisor port.** Node history (`nodeMetrics`, `nodeResources`) sits
   beside `vmMetrics`; the metrics-source port stays current-load only.

## Consequences

- Load shows with no agent on hosts that run under a supported hypervisor; Beszel stays useful for
  containers and hosts outside the hypervisor.
- Any later hypervisor adapter gets health load by implementing one method.
- Two sources can report the same entity (Beszel inside a VM, the hypervisor outside it); the health
  view shows both samples, labelled by source.
