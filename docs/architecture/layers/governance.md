# Governance

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Governance keeps a record that cannot be quietly changed. It also holds the decisions behind the design.

## Owner

Both (core and gateway).

## Ports

one hash-chained audit chain each, linked by trace id

- Hash-chained audit log, with decisions kept as ADRs ([ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md)).

## Built today and planned

State: **Built**.

Built. The audit log is hash-chained, with an integrity check. Decisions are ADRs.

Cards that change this layer:

- TASK-201: the gateway gets its own audit chain.
- TASK-215: the gateway container.

## Reference pattern

- **What the hosted reference service does:** A managed registry and audit service governs which agents and tools may run.
- **What infra-plane does:** Infra-plane keeps one hash-chained chain per half and links them by trace id.
- **Where they differ:** Two chains must tell one story. The Audit page joins them.
