# Human approval

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Human approval keeps a person in charge of every write. A change is planned, approved by a person, then applied.

## Owner

Core.

## Ports

plan gate (ADR-0009); notifier (ADR-0030)

- Plan gate ([ADR-0009](../../adr/0009-gate-writes-at-the-tool.md)).
- Notifier port ([ADR-0030](../../adr/0030-alert-intake-and-notifier-ports.md)).
- Group approvers ([ADR-0102](../../adr/0102-group-approvers-by-signed-in-members.md)).

## Built today and planned

State: **Built**.

Built. Writes go through plan, approve and apply. A group counts as an approver only through its signed-in members.

Cards that change this layer:

- No card changes this layer. TASK-202 adds a rule: a tainted turn's writes always need full approval.

## Reference pattern

- **What the hosted reference service does:** A managed approval step pauses an agent until a person confirms.
- **What infra-plane does:** Infra-plane gates writes at its own tools. The plan is the unit of approval.
- **Where they differ:** The gate sits in the core, not in the agent runtime, so any caller meets it.
