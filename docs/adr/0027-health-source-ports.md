---

number: 0027
title: Health-source ports, runtime-neutral, with Gatus and Beszel as the first adapters
date: 2026-12-11
status: Accepted
tags: [architecture, ports, health, monitoring, gatus, beszel]
---

# ADR-0027: Health-source ports, runtime-neutral, with Gatus and Beszel as the first adapters

## Context

Inventory and the workload runtime say what exists and what runs. They do not say whether it is
healthy. The operator wants one place that joins service checks, host metrics and container health,
and that flags checks which are silent, can never fail, or point at nothing (spec 045, TASK-66).

The reference deployment runs Gatus for checks and Beszel for host metrics, but the rule set for
the whole product is the one ADR-0026 recorded: people may not run any particular monitor, so the
product depends on ports and never on one tool. ADR-0005 requires a port for every external
system. ADR-0007 and ADR-0015 read live state in place. ADR-0002 keeps site data out of the
repository.

## Decision

1. **Two read ports, not one.** A `CheckSourcePort` answers "which checks exist and what were
   their recent results" (`listChecks`). A `MetricsSourcePort` answers "how loaded are the hosts"
   (`listHosts`, and `listContainers` when it declares the capability). A deployment may have
   either, both or neither, from any product.
2. **Neutral nouns.** Check, result, host sample and container sample. Nothing in the core, the
   API, the MCP tools or the pages names Gatus or Beszel.
3. **A `capabilities()` record per port.** Check source: `conditions`, `interval`, `history`.
   Metrics source: `containers`. A capability an adapter lacks is absent from the product, never
   shown empty; a method it cannot serve throws `PortError("Unsupported")`.
4. **Read-only.** Neither port has a write. Adapters throw only `PortError` with `Unreachable`,
   `Forbidden`, `Invalid` or `Unsupported`; a credential never appears in a message.
5. **Gatus and Beszel are the first adapters** (`health-gatus`, `metrics-beszel`), each tested
   against a local fixture server. A fake adapter (`health-fake`) serves tests and the demo stack.
6. **Sources come from deployment configuration** (`IP_HEALTH_SOURCES_FILE`), never the
   repository (ADR-0002); credentials are read from environment variables the file names.
7. **Container health joins from the workload runtime** (ADR-0026), not from a monitor. The runtime
   port gains an optional `logCap` on `Workload` so a missing log size limit can be reported.
8. **State and findings are computed in the core** from neutral results, so every adapter gets the
   same rules and the same words.

## Consequences

- A deployment with only Gatus gets checks without host metrics, and the reverse; with neither,
  container health from the runtime still appears.
- Adding Uptime Kuma, Prometheus or another monitor is a new adapter package passing the shared
  contract suite, with no core change.
- Adapters depend on vendor field names the repository cannot verify offline; each assumption is
  recorded in the feature's deviations and checked against the live product before release.
- Tests never contact a real monitor.

## References

- ADR-0005 (ports and adapters), ADR-0007 and ADR-0015 (live sources), ADR-0026 (workload
  runtime, runtime-neutral rule), ADR-0002 (no site data), ADR-0021 (contracts and error codes).
- `specs/045-unified-health/spec.md`, `research.md` R1 to R7.
