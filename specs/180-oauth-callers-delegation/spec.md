# Feature Specification: OAuth callers and the delegation port

**Spec:** 180 · **Card:** TASK-205 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0135 (delegation port; Keycloak adapter with operators signing in through Keycloak
brokering the existing provider; JWT-grant mode; self-issued; fail closed), ADR-0127 (identity
layer; gateway import rule), ADR-0070 (gateway caller-auth port), ADR-0013 (OIDC sign-in), ADR-0101
(credential broker stays), ADR-0133 (Cedar per tool), spec 178 (bundles; actor keys for limits).
Integration rules: adapters chosen in config, none on by assumption; a docs page per adapter with
config keys, a copy-paste example and how to verify; zod config with doc-page errors; a fake.

## The subject-token question (AC #4)

Answered before build, in ADR-0135: Keycloak's standard token exchange accepts only subject tokens
Keycloak issued. The `keycloak` adapter therefore has two modes:
- `mode: standard` (default): operators sign in through Keycloak, which brokers the existing
  provider (the app's `IP_OIDC_ISSUER` points at the Keycloak realm). The app stores the
  operator's Keycloak refresh token and uses a fresh access token as the subject token.
- `mode: jwt-grant`: the existing provider's ID token is turned into a Keycloak token by the JWT
  authorization grant (RFC 7523; Keycloak preview feature since 26.5), then exchanged. For
  deployments that keep signing in with their provider.

## Decisions

- **D1. OAuth caller auth.** A second `GatewayCallerAuthPort` adapter, `oauth`, beside agent keys:
  validates a bearer JWT access token against the configured issuer's JWKS (signature, `iss`,
  `aud` = the gateway's resource URL, `exp`/`nbf` with 60 s skew), maps `sub` (+ `azp` client id)
  to a caller, and reads reachable upstreams from a configured claim (`IP_GATEWAY_OAUTH_UPSTREAMS_CLAIM`,
  default `mcp_upstreams`, list or space-separated; missing = none, closed by default). A
  `caller-auth` chain tries agent keys then OAuth by token shape (agent keys keep their prefix).
  Config: `IP_GATEWAY_OAUTH=on|off` (default off), `IP_GATEWAY_OAUTH_ISSUER`,
  `IP_GATEWAY_OAUTH_AUDIENCE` (default the public gateway URL), `IP_GATEWAY_OAUTH_JWKS_URL`
  (default from discovery). JWKS cached with refresh on unknown `kid` (at most once a minute).
  The JWT checking code lives in a new adapter package `packages/caller-auth-oauth` using
  `jose`; the gateway sees only the port.
- **D2. Protected-resource metadata.** When OAuth callers are on, the gateway serves RFC 9728
  metadata at `/.well-known/oauth-protected-resource` and per endpoint
  (`/.well-known/oauth-protected-resource/mcp/gateway/<upstream>` and `.../bundle/<name>`):
  `resource`, `authorization_servers: [issuer]`, `bearer_methods_supported: ["header"]`,
  `scopes_supported` (configured). A 401 from an MCP endpoint carries
  `WWW-Authenticate: Bearer resource_metadata="<url>"` as the MCP authorization spec requires.
- **D3. Delegation port.** `DelegationPort` declared in `packages/gateway/src/ports/delegation.ts`:
  `exchange({ subject: { kind: operator, id, token? }, actor: { kind: agent | operator, id },
  audience, scopes, ttlSeconds }) → { token, expiresAt, tokenId }`; contract tests in the gateway
  package, run by every adapter. The relay, for an upstream whose config has `delegation`, asks the
  port for a token for the call's subject and actor and sends it as `Authorization: Bearer` in place
  of the upstream's configured header; tokens are cached per (subject, actor, audience, scopes)
  until 30 s before expiry, in memory only. Subject: the operator the caller acts for (an agent
  key's owning operator, an OAuth caller's `sub`, the signed-in operator for in-app calls).
- **D4. Per-upstream opt-in.** Upstream fields (file and app records) gain `delegation?: {
  adapter: "self-issued" | "keycloak" | "fake", audience, scopes?: string[], ttlSeconds?: (60..3600,
  default 300) }`. Unset: today's behaviour. Settings shows it per upstream and lets the operator
  edit it. An upstream with delegation but no configured adapter is a start-up problem.
- **D5. Self-issued adapter** (`packages/delegation-self-issued`): signs an ES256 JWT with
  `iss` = the gateway's public URL, `aud` = audience, `sub` = operator id, `act: { sub: actor }`
  (RFC 8693), `scope`, `jti`, `iat`, `exp`. Key from `IP_DELEGATION_SIGNING_KEY_ENV` (env-var name
  holding a PEM PKCS#8 key) or generated at start-up when `IP_DELEGATION_SIGNING_KEY=ephemeral`
  (demo only; refused when NODE_ENV=production). JWKS published at
  `/.well-known/jwks.json` on the gateway. Uses `jose`.
- **D6. Keycloak adapter** (`packages/delegation-keycloak`), modes per "The subject-token question":
  - `standard`: POST `grant_type=urn:ietf:params:oauth:grant-type:token-exchange`,
    `subject_token` (the operator's current Keycloak access token), `subject_token_type=
    ...:access_token`, `audience`, `scope`, client credentials of a confidential exchange client
    (`IP_DELEGATION_KEYCLOAK_CLIENT_ID`, secret by env-var name). The actor is sent as an
    `actor_token` only when the agent has its own Keycloak client (configured map); otherwise the
    upstream sees only the user, and the gateway's audit records the acting agent. (Keycloak's
    standard exchange does not add arbitrary actor claims; the self-issued adapter does.)
  - `jwt-grant`: first `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` with the
    provider's ID token as `assertion`, then the standard exchange above.
  - Config: `IP_DELEGATION_KEYCLOAK_URL` (realm base URL), `_CLIENT_ID`, `_CLIENT_SECRET_ENV`,
    `_MODE`, `_TIMEOUT_MS`. Errors map to `delegation.unavailable` (502) or
    `delegation.refused` (403, Keycloak said no); the error body never echoes tokens.
- **D7. Operator Keycloak session.** For `standard` mode, the OIDC sign-in (identity-oidc) gains
  `IP_OIDC_KEEP_REFRESH_TOKEN=on` (default off): on callback the refresh token is stored on the
  session record encrypted with AES-256-GCM under a key from `IP_SESSION_TOKEN_KEY_ENV` (env-var
  name). The delegation adapter gets the subject token through a `SubjectTokenPort` the app wires
  (refreshing with the stored refresh token; a failed refresh refuses the call and the operator is
  asked to sign in again). Sign-out deletes it. Agent keys act for their owning operator: an agent
  call uses that operator's stored token; if none is stored (operator never signed in through
  Keycloak since enabling), the call is refused with `delegation.unavailable` and an Inbox item
  `delegation.sign_in_needed` tells the operator.
- **D8. Fake adapter** (`packages/delegation-fake` or inside the gateway test kit): returns
  deterministic tokens, records calls, can be told to fail.
- **D9. Fail closed and audit.** Any exchange failure refuses the call (`delegation.unavailable`
  / `delegation.refused`); never falls back to the shared upstream credential. Each call through
  delegation is audited with `delegation: { adapter, tokenId, audience, expiresAt }`. New error
  codes in contracts with statuses and tests. Cedar context gains `context.delegated` (boolean) so
  policies can require it for an upstream's tools.
- **D10. Docs and deployment.** `docs/identity/oauth-callers.md`,
  `docs/identity/delegation-self-issued.md`, `delegation-keycloak.md` (both modes, a realm
  example with an identity-provider broker to a generic OIDC provider, exchange client, audience
  mapper; placeholders `auth.example.internal`), `delegation-fake.md`; each with config keys, a
  copy-paste example and how to verify (`curl` the PRM, decode a token). Identity layer page and
  `docs/mcp-gateway.md` updated; ADR-0135 row in `docs/adr/README.md`. The production realm lives
  in the deployment repository and is not part of this card.

## Success criteria

- **SC1.** An OAuth client with a valid token reaches its allowed upstreams; a wrong audience,
  issuer or expired token gets 401 with `WWW-Authenticate` naming the PRM URL; the PRM documents
  are served when on and absent when off. (AC #1)
- **SC2.** With no `delegation` on an upstream, calls use the configured credential as before;
  with it, calls carry a delegated token and the audit shows its id; a failing exchange refuses
  the call. (AC #2)
- **SC3.** Self-issued, Keycloak (both modes, against a local fake token endpoint in tests) and
  fake adapters pass the port's contract tests and each has a doc page with a working example.
  (AC #3)
- **SC4.** The subject-token question is answered above and in ADR-0135. (AC #4)

## Out of scope

The production Keycloak realm (deployment repository); per-agent Keycloak clients beyond the
configured map; delegation for non-OAuth targets (broker, ADR-0101).
