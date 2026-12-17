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

Cedar sits behind the authorization port ([ADR-0100](../../adr/0100-authorization-policy-engine.md)).
Each operation is its own Cedar action, `tool:<id>`, inside its coarse action, and a policy sees the
tool's validated arguments as `context.input` and the turn's `context.taint` ([ADR-0133](../../adr/0133-cedar-over-tool-calls.md),
Proposed; spec 172). Pass-through tools share `ext.read` and `ext.change`, and the gateway asks the
same policy set through its own port. Tool lists show only what the caller may call. A policy marked
`@mode("log-only")` is evaluated beside the enforced set and audited as `authz.would_deny`. Every
decided call names its policy ids on its audit row and span. `context.taint` is always `clean` until
the guard port sets it.

Cards that change this layer:

- TASK-203: Cedar over tool calls, including arguments (built, ADR-0133 awaiting acceptance).

## Reference pattern

- **What the hosted reference service does:** A managed policy engine checks each tool call before it runs.
- **What infra-plane does:** Infra-plane uses one Cedar policy set behind a port. The gateway and the core each evaluate it where the call is.
- **Where they differ:** Policy is a deterministic gate. It is never replaced by a model verdict.
