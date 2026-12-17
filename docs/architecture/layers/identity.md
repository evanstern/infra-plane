# Identity

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Identity says who is calling and on whose behalf. It also hands out short-lived credentials for target systems.

## Owner

Gateway.

## Ports

caller auth; new delegation port; credential broker (ADR-0101)

- Caller-auth port, OIDC sign-in and agent keys ([ADR-0013](../../adr/0013-oidc-sign-in.md)).
- Credential broker ([ADR-0101](../../adr/0101-credential-broker.md)).
- New **delegation** port, planned.

## Built today and planned

State: **Partial**.

Operators sign in with OIDC. Agents use revocable keys and cannot approve. The broker mints a short-lived credential per action. Callers cannot yet delegate their identity.

Cards that change this layer:

- TASK-205: OAuth callers and the delegation port.
- Open question: standard token exchange needs a subject token issued by the identity provider itself. Check this before the spec.

## Reference pattern

- **What the hosted reference service does:** A managed identity service issues tokens and exchanges them for delegated access.
- **What infra-plane does:** Infra-plane keeps sign-in, agent keys and the broker behind ports, and adds delegation as a new port.
- **Where they differ:** Delegation is not built. Agents still cannot approve their own changes.
