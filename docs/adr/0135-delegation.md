---

number: 0135
title: Delegated credentials through an opt-in delegation port; operators sign in through Keycloak for its adapter
date: 2026-12-17
status: Accepted
tags: [identity, oauth, delegation, gateway, mcp]
---

# ADR-0135: Delegated credentials through an opt-in delegation port; operators sign in through Keycloak for its adapter

Settles the delegation open question of ADR-0127. Keeps ADR-0101 (credential broker) for targets
that do not speak OAuth. The operator chose the Keycloak sign-in route on 2026-12-17 (agent platform
build sweep, checkpoint AP-OC-4).

## Context

Today the gateway calls an upstream MCP server with one credential per upstream, configured by
name. The upstream cannot tell which operator, or which agent acting for which operator, made the
call, and it cannot apply its own per-user rules. The identity layer of ADR-0127 asks for
on-behalf-of (OBO) credentials: the gateway exchanges the caller's identity for a short-lived token
for one upstream (RFC 8693 token exchange), carrying both the user and the acting agent.

Keycloak's standard token exchange (26.2 and later) accepts only subject tokens that Keycloak
issued itself. The app signs operators in with OIDC against an existing provider (ADR-0013), whose
tokens Keycloak would not accept. Two routes exist: operators sign in through Keycloak, which
brokers the existing provider, so the app holds a Keycloak token; or Keycloak's JWT authorization
grant turns an outside token into a Keycloak one, which is a preview feature since 26.5.

The project's integration rules also require that nothing assumes one vendor, and that adopters can
run the gateway without an identity provider at all.

## Decision

1. **A delegation port**, `DelegationPort.exchange({ subject, actor, audience, scopes, ttlSeconds })
   → { token, expiresAt, tokenId }`, declared in the gateway (structurally, per ADR-0127's import
   rule). Adapters are chosen in config, none on by assumption: `self-issued`, `keycloak`, `fake`.
2. **Off by default, on per upstream.** An upstream's config names `delegation: { adapter,
   audience, scopes }`. Without it, the upstream gets its configured credential as today.
3. **Self-issued** is the zero-dependency adapter: the gateway signs a short-lived JWT for the
   upstream's audience with its own key, with `sub` = the operator, `act` = the agent (RFC 8693
   actor claim), and publishes its JWKS so the upstream can verify it.
4. **Keycloak** uses standard token exchange. For this adapter, **operators sign in through
   Keycloak, which brokers the existing sign-in provider**; the app keeps the operator's Keycloak
   refresh token server-side, encrypted, and uses a fresh access token as the subject token. The
   adapter also supports the JWT authorization grant as a configured mode, for deployments that
   accept a preview feature, so the existing provider's token can be used directly.
5. **The credential broker stays** (ADR-0101) for targets that do not speak OAuth (hypervisor
   APIs, SSH, forges with app tokens). Delegation is for OAuth-protected MCP upstreams.
6. **Callers may be OAuth clients.** The gateway accepts OAuth bearer tokens as a caller-auth
   adapter beside agent keys, and publishes protected-resource metadata (RFC 9728) naming its
   authorization server.
7. **Fail closed.** If an exchange fails, the call is refused with `delegation.unavailable`; the
   gateway never falls back to the upstream's shared credential for an upstream configured for
   delegation. Tokens are audited by id, audience and expiry, never by value.

## Consequences

- An upstream can apply its own per-user rules and audit, and knows which agent acted.
- The production deployment needs a Keycloak realm that brokers the existing sign-in provider (set
  up in the deployment repository), and operators' sign-in moves to it when the Keycloak adapter is
  used. Deployments without Keycloak use the self-issued adapter or no delegation.
- The app now stores an operator refresh token (encrypted) when the Keycloak adapter is on.

## References

- ADR-0013, ADR-0070, ADR-0101, ADR-0127, ADR-0133.
- RFC 8693 (OAuth 2.0 Token Exchange), RFC 9728 (OAuth 2.0 Protected Resource Metadata),
  RFC 7523 (JWT bearer grant).
- Keycloak documentation: standard token exchange (26.2), JWT authorization grant (preview, 26.5).
- Spec 180 (OAuth callers and delegation).
