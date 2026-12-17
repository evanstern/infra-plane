# Identity

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Identity says who is calling and on whose behalf. It also hands out short-lived credentials for target systems.

## Owner

Gateway.

## Ports

caller auth; new delegation port; credential broker (ADR-0101)

- Caller-auth port, OIDC sign-in and agent keys ([ADR-0013](../../adr/0013-oidc-sign-in.md)).
- Credential broker ([ADR-0101](../../adr/0101-credential-broker.md)).
- **Delegation** port ([ADR-0135](../../adr/0135-delegation.md)), opt-in per upstream: adapters [self-issued](../../identity/delegation-self-issued.md), [keycloak](../../identity/delegation-keycloak.md) and [fake](../../identity/delegation-fake.md).
- OAuth callers, a second caller-auth adapter beside agent keys: [OAuth callers](../../identity/oauth-callers.md).

## Built today and planned

State: **Partial**.

Operators sign in with OIDC. Agents use revocable keys, or OAuth access tokens when turned on, and cannot approve. The broker mints a short-lived credential per action. An upstream can be set up to receive a short-lived token for the calling operator, with the agent as actor, in place of its shared credential. Both are off until the deployment config turns them on.

Cards that change this layer:

- TASK-205: OAuth callers and the delegation port (built).
- Standard token exchange needs a subject token issued by Keycloak itself, so the Keycloak adapter has operators sign in through Keycloak, or uses the JWT authorization grant (see the [Keycloak page](../../identity/delegation-keycloak.md)).

## Reference pattern

- **What the hosted reference service does:** A managed identity service issues tokens and exchanges them for delegated access.
- **What infra-plane does:** Infra-plane keeps sign-in, agent keys and the broker behind ports, and adds delegation as a new port.
- **Where they differ:** Delegation is opt-in per upstream and only for OAuth-protected MCP upstreams; the broker stays for targets that do not speak OAuth. Agents still cannot approve their own changes.
