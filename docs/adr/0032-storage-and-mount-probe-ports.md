---

number: 0032
title: Storage and mount-probe ports, several adapters and several instances of each
date: 2026-12-12
status: Accepted
tags: [architecture, ports, storage, nas, mounts, forecast]
---

# ADR-0032: Storage and mount-probe ports, several adapters and several instances of each

## Context

The operator wants to see share health and stale mounts, remount through the gate, and learn when
storage will fill (spec 060, TASK-43). Two different parties hold those facts. The NAS knows its
volumes, shares and how much space they use. Only a client host knows whether its own mount still
answers: a mount can hang while the NAS is healthy. No single port can answer both.

The operator's rules (2026-12-11) apply: never assume one tool or vendor, every integration is a
port with pluggable adapters, and **decision 3: the Storage port must allow several adapters and
several instances of one adapter**. ADR-0005 requires a port for every external system. ADR-0009
gates every write. ADR-0027 gave health its read ports and its neutral-nouns rule, and ADR-0026 set
the runtime-neutral rule this decision follows. ADR-0007 reads state in place, and a NAS API answers
current use only, so history for a forecast has to be infra-plane's own. ADR-0002 keeps site data
out of the repository.

## Decision

1. **Two ports, not one.** A `StoragePort` (appliance side: `listVolumes`, `listShares`) and a
   `MountProbePort` (client side: `probe`, and `remount` when it declares the capability). Neither
   names a vendor.
2. **One port object per configured instance.** The composition root builds N storage ports and M
   mount probes from any mix of adapter kinds. Every port has an instance `name` and a `kind`.
   A share is identified by its instance and its name: the entity key is
   `share:<instance>/<share>`, and the instance name contains no `/`.
3. **Neutral nouns and capabilities.** Volume, share, mounted client, probed mount. Storage
   capabilities are `volumes`, `shares`, `quotas`; mount-probe capabilities are `remount`. A
   capability an adapter lacks is absent from the product, never shown empty; a method it cannot
   serve throws `PortError("Unsupported")`.
4. **Read-only toward the NAS.** No adapter writes to an appliance. The only write in the
   feature is a remount on a client host, and it is a gated plan (ADR-0009, ADR-0022): action
   family `storage.remount`, effect class change, preview, approval, audit and a re-probe. Agents
   may propose it and never approve it.
5. **Adapters throw only `PortError`** with `Unreachable`, `Forbidden`, `Invalid` or `Unsupported`;
   a credential never appears in a message. Reads take a deadline; a deadline already past throws
   `Unreachable`.
6. **First adapters.** `storage-fake` and `mount-fake` (tests and demo), `storage-synology` (the
   Synology DSM web API with a read-only account) and `mount-ssh` (the system `ssh` client, a fixed
   read-only probe command, remount through one narrow sudo rule). These are the recommended
   answers to the open questions Q-A and Q-B; they hold until the operator answers otherwise.
7. **History is infra-plane's own.** A storage service samples capacity into a new record type
   `capacity-sample` and forecasts from those samples (least squares over a window, Q-C). VM disks
   use the hypervisor's sizes and the metrics source's disk use as samples, so no new port.
8. **Reachability is a check.** The storage service is a check source named `storage` with check
   kinds `share` (a client mount) and `volume` (a NAS volume), so it joins the health report, the
   Check family and `check.down` with no new path. Capacity is a small state family of its own:
   `ok`, `filling`, `full`, `unknown`.
9. **Configuration is deployment data** (`IP_STORAGE_FILE`, or `IP_STORAGE=fake` for the demo);
   credentials and key paths come from environment variables the file names (ADR-0002).

## Consequences

- Adding TrueNAS or a second Synology is a new adapter package (or a deployment-file entry) and the
  composition root; no core change.
- A deployment may run several NAS instances and several probes, each reporting on its own.
- The product keeps its own samples, which cost storage and need retention; the record store has no
  delete today, so retention may be advisory until it does.
- Adapters depend on vendor field names the repository cannot verify offline; each assumption is
  recorded in the feature's deviations and checked against the live product before release.
- Tests never contact a real NAS or host. No live test and no remount against a real host runs
  without the operator's go-ahead.

## References

- ADR-0005 (ports and adapters), ADR-0007 (query in place), ADR-0009 (gate writes), ADR-0011
  (record ownership), ADR-0022 (capability registry), ADR-0026 (runtime-neutral rule), ADR-0027
  (health-source ports), ADR-0002 (no site data).
- `specs/060-storage-health/spec.md`, `research.md` R1 to R8.
