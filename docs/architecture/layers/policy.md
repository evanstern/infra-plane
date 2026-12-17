# Policy

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Policy decides who may do what. It is one rule set, checked at the place where the call happens.

## Owner

Both (gateway and core).

## Ports

authorization (ADR-0100), one policy set, evaluated where the call is

- Authorization port, with Cedar embedded first ([ADR-0100](../../adr/0100-authorization-policy-engine.md)).

## Built today and planned

State: **Partial**.

Cedar sits behind the authorization port. Its actions are coarse and it does not see tool arguments.

Cards that change this layer:

- TASK-203: Cedar over tool calls, including arguments.

## Reference pattern

- **What the hosted reference service does:** A managed policy engine checks each tool call before it runs.
- **What infra-plane does:** Infra-plane uses one Cedar policy set behind a port. The gateway and the core each evaluate it where the call is.
- **Where they differ:** Policy is a deterministic gate. It is never replaced by a model verdict.
