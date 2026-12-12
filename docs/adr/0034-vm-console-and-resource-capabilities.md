---

number: 0034
title: VM console and resource capabilities on the hypervisor port, and a media-server port
date: 2026-12-12
status: Accepted
tags: [architecture, ports, hypervisor, console, resources, media-server, safety]
---

# ADR-0034: VM console and resource capabilities on the hypervisor port, and a media-server port

## Context

A VM page should show allocation and use over time, offer right-sizing hints, grow a disk through
the gate, open an in-app console, and show GPU passthrough and transcode load (spec 062, TASK-65).
ADR-0005 requires a port for every external system, and ADR-0009 gates every write at the tool.
ADR-0002 keeps site data out of the repository.

The open question on the card was whether the console works with API-token auth. Forum reports say
it does not:

- https://forum.proxmox.com/threads/unable-to-connect-to-vncwebsocket-endpoint-via-api-token.113420
  (2022 to 2025: the `vncwebsocket` endpoint rejects a token, "does not look like a valid user
  name"; a password login and the resulting `PVEAuthCookie` work).
- https://forum.proxmox.com/threads/api-route-vncwebsocket-accessible-via-api-token.149199
  (2024: 401 with an Administrator token; no answer).

No vendor statement contradicts this. The operator answered the question (Q-A, 2026-12-12): use a
separate console-only user with the console right on the VMs, its password kept in the password
manager, and log in for a ticket per session.

## Decision

1. **Optional capabilities on the hypervisor port.** `capabilities()` gains `resources`,
   `metrics`, `resizeDisk` and `console`. The methods `vmResources`, `vmMetrics(timeframe)`,
   `resizeDisk(ref, disk, newSizeGiB)` and `openConsole(ref)` throw `Invalid` when the capability
   is false. An adapter without them still passes the contract suite and the VM page works
   without the new parts.
2. **The token is not used for the console.** The adapter takes a separate console credential
   (user and password, as values from the composition root), logs in for a ticket per session,
   and never stores or logs it.
3. **The console is an operator session, not a plan.** `openConsole` returns a handle with a
   `connect()` that yields a byte duplex and a `close()`. The server pipes bytes and sees no
   ticket, credential or hypervisor address. The console is operator-only, audited at open and
   close, one session per VM per operator, closed after idle, and never recorded.
4. **Disk growth is a plan** (ADR-0009): `vm.disk.grow` with an absolute size, grow only. Shrink
   and sizes above a configured ceiling are refused before a plan (`vm.disk_shrink`,
   `vm.disk_ceiling`). The guest filesystem is not grown.
5. **A media-server port** with `listTranscodes`, a fake, and Emby first. Adapter field names
   that cannot be verified offline are verified only against fixtures and recorded in the
   feature's deviations.
6. **Nothing runs against a real host or media server in tests.** The console flow is verified
   live before production, with the operator's go-ahead.

## Consequences

- Adding another hypervisor or media server is a new adapter passing the shared contract suites.
- A console needs a Proxmox user the operator creates, and a credential in deployment
  configuration (ADR-0002).
- The console flow is unverified against a live host until the operator allows it.

## References

- ADR-0005 (ports and adapters), ADR-0009 (gate writes), ADR-0022 (effect classes).
- specs/062-vm-console-resources (spec, plan, research R1 to R6).
