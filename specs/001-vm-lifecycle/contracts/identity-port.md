# Contract: identity port (operator sign-in)

Operators sign in through OpenID Connect (ADR-0013). The core sees only this port. The OIDC
adapter (`packages/identity-oidc`) and a fake issuer used by tests both pass the suite in
`packages/core/test/contract/identity.contract.ts`.

## Operations

| Operation | Notes |
|---|---|
| `beginSignIn(returnTo)` | Returns the provider redirect URL plus state, nonce and PKCE verifier to keep in a short-lived signed cookie |
| `completeSignIn(callbackUrl, saved)` | Validates state, nonce, PKCE, issuer, audience and signature; returns `{ subject, issuer, displayName, groups }` |
| `isOperator(identity)` | True only if `groups` contains the configured operator group, or `subject` is on the configured allow-list |
| `signOutUrl(idTokenHint)` | Provider end-session URL when the provider offers one, else null |
| `capabilities()` | `{ endSession, groupsClaim }` |

## Rules

- At least one of `IP_OIDC_OPERATOR_GROUP` or `IP_OIDC_OPERATOR_SUBJECTS` MUST be set. infra-plane
  refuses to start otherwise: "anyone the provider signs in" is never an operator.
- Authorization-code flow with PKCE only. No implicit flow, no password grant.
- There is no bypass flag and no built-in account. Tests and the quickstart sign in against the
  fake issuer, which speaks real OIDC.

## Contract suite

1. A valid sign-in round-trip returns the subject, issuer and groups.
2. A tampered state, a replayed nonce, a wrong audience or an expired token are refused.
3. A signed-in user outside the operator group and allow-list is refused and audited.
4. Start-up fails when neither operator setting is present.
