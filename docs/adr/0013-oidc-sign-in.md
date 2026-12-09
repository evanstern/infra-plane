---

number: 0013
title: Operators sign in with OIDC; agents use revocable keys and cannot approve
date: 2026-12-09
status: Accepted
tags: [security, identity]
---

# ADR-0013: Operators sign in with OIDC; agents use revocable keys and cannot approve

## Context

Only an operator may approve a change (ADR-0009). infra-plane is meant for other sites too, and
each site already runs, or can run, its own identity provider. infra-plane should not become a
password store. Agents need credentials of their own that cannot be used to approve anything.

## Decision

1. **Operators sign in through OpenID Connect** against any standard provider (for example
   Pocket ID, Authelia, Authentik, Keycloak). Only the authorization-code flow with PKCE is
   used.
2. **Who counts as an operator is explicit.** A signed-in user is an operator only if the
   configured group claim holds the configured operator group, or the user's subject is on a
   configured allow-list. infra-plane refuses to start when neither is configured.
3. **Agents use per-agent API keys.** An operator creates, names and revokes them. infra-plane
   stores only a hash and shows each key once.
4. **Credentials are tied to their surface.** Operator sessions work only on the UI and its
   API. Agent keys work only on the MCP endpoint. The agent surface has no approve operation.
5. **No bypass and no built-in account.** Tests and the demo stack sign in against a fake OIDC
   issuer that speaks real OIDC.
6. Identity is a port with a contract suite (ADR-0005): an OIDC adapter and the fake issuer.
7. Operator sessions and agent keys are security records of infra-plane itself. They extend
   ADR-0011's record types but are not transferable: they always stay in the built-in store.

## Consequences

- infra-plane stores no passwords. Sites reuse their existing single sign-on and second factor.
- **No break-glass.** When the identity provider is down, no operator can sign in, and no
  approval can happen. Accepted: a write that cannot be approved is the safe failure.
- A site without an identity provider must deploy one first. The deployment guide names
  options.
- Agents can read and propose, but every change still needs a human in the UI.

## References

- ADR-0005 (ports and adapters), ADR-0009 (gate writes at the tool).
- specs/001-vm-lifecycle/contracts/identity-port.md and agent-tools.md.
