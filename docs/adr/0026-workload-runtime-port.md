---

number: 0026
title: Workload-runtime port, runtime-neutral, with a Docker adapter through a relay
date: 2026-12-11
status: Accepted
tags: [architecture, ports, runtime, docker, gate]
---

# ADR-0026: Workload-runtime port, runtime-neutral, with a Docker adapter through a relay

## Context

Inventory reaches the VM and stops there. The operator wants each VM's stacks, workloads,
volumes and networks, on-demand logs, and gated restart and stop (spec 044, TASK-45). Two
operator answers (2026-12-11, OC-4) shape the decision.

On how a Docker engine is reached: a read-limited socket-proxy relay on each host, not a TLS
engine socket and not an SSH tunnel.

On the rule for the whole product: "people may not be using docker for everything. For Docker
this works, for Podman maybe not, and for bare metal not at all. Ports and adapters. But let's
do it this way for a dockerized system or when Docker is needed, used or set up."

ADR-0005 already requires a port for every external system. ADR-0007 and ADR-0015 query live
state in place. ADR-0009 gates every write at infra-plane's tools.

## Decision

1. **One `WorkloadRuntimePort`** with neutral nouns: host, stack, workload, volume, network, log
   line. Nothing in the core, the API, the MCP tools or the pages assumes Docker.
2. **A `capabilities()` record** (stacks, volumes, networks, health, logs, follow, restart,
   stop). A section or action an adapter cannot do is absent from the product, never shown
   empty, and the port method throws `PortError("Unsupported")`.
3. **Docker is the first adapter**, for hosts that run Docker. A stack is a Compose project
   (`com.docker.compose.project`); workloads outside one belong to the host's `ungrouped`
   stack. Podman and systemd are later adapters of the same port with no core change.
4. **The Docker adapter speaks the plain Engine HTTP API** to a read-limited relay at a
   configured URL, with an optional bearer token read from an environment variable the host's
   configuration names, and optional mTLS. It calls only: `GET /containers/json`,
   `GET /containers/{id}/json`, `GET /containers/{id}/logs`, `GET /volumes`, `GET /networks`,
   `GET /version`, `GET /_ping`, `POST /containers/{id}/restart`, `POST /containers/{id}/stop`.
   There is no exec, create, remove or pull anywhere.
5. **Restart and stop are plan actions** (`workload.restart`, `workload.stop`) through the same
   gate as VM actions (ADR-0009): approval, drift check, audit. The port has no other write.
   The plan target becomes a union of the VM target and a workload target; stored records
   without a `kind` read as `vm`.
6. **The gate is split into action families** behind one internal interface; the VM family is
   today's behaviour moved, with every existing gate test unchanged.
7. **Hosts come from deployment configuration** (`IP_RUNTIME_HOSTS_FILE`), never the repository
   (ADR-0002). With no file the feature is absent everywhere. Secrets come from the environment.
8. **A fake adapter** serves tests and the demo stack, placed on the fake hypervisor's VMs.

## Consequences

- A host without Docker, or with a runtime that cannot report networks, still gets the sections
  it can fill. Nothing claims "none" for what was never read.
- The relay is the security boundary: the product cannot reach a call the relay refuses, and the
  adapter does not attempt one.
- The gate gains a second action family; approval, expiry, claim and audit are shared.
- Adding Podman or systemd is a new adapter package passing the shared contract suite.
- Tests never contact a real host; the Docker adapter is tested against a local fixture server.

## References

- ADR-0005 (ports and adapters), ADR-0007 and ADR-0015 (live sources), ADR-0009 (gate),
  ADR-0002 (no site data), ADR-0021 (contracts and error codes).
- `specs/044-workload-runtime/spec.md` (Input: the operator's OC-4 answer and rule),
  `research.md` R1 to R5.
