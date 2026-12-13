---

number: 0091
title: A hypervisor's storage pools are storage-port volumes; history is an optional capability
date: 2026-12-12
status: Accepted
tags: [architecture, storage, hypervisor, ports]
---

# ADR-0091: A hypervisor's storage pools are storage-port volumes; history is an optional capability

## Context

The storage port (ADR-0032) models an appliance's volumes and shares, and feeds storage health and
the capacity forecast. Proxmox storage pools have the same facts (size, use, active) and keep their
own history (TASK-108). Evan picked, on 2026-12-12, a Proxmox adapter on the storage port over a
hypervisor port capability.

## Decision

1. A Proxmox storage instance is one more storage-port adapter (kind `proxmox`). Each enabled pool
   is a volume; a shared pool appears once. It has no shares.
2. It reads through the configured Proxmox connection; the storage file names no URL or
   credential for it.
3. The storage port gains an optional `history` capability. The forecast uses a port's history
   when it has too few samples of its own; nothing extra is stored.

## Consequences

- Storage health, checks and the forecast cover hypervisor pools with no new page or service.
- Any appliance adapter can later serve history the same way.
- A pool that is also an appliance volume (an NFS export from the NAS) shows twice, once per source.
