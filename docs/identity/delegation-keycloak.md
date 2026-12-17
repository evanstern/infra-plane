# Delegation: Keycloak adapter

The gateway asks Keycloak for a token for the upstream's audience by standard token exchange
([RFC 8693](https://www.rfc-editor.org/rfc/rfc8693)), for the operator the call is for, with the
agent as the actor. The upstream then receives a token that Keycloak signed. Off by default; see
[ADR-0135](../adr/0135-delegation.md).

Keycloak can exchange only a token it issued itself, so the operator's token must come from
Keycloak. Two modes:

- `standard` (default): operators sign in to infra-plane **through Keycloak**, which brokers your
  existing sign-in provider (an identity-provider broker). Point `IP_OIDC_ISSUER` at the Keycloak
  realm. The app keeps the operator's Keycloak refresh token, encrypted, and uses a fresh access
  token as the subject token.
- `jwt-grant`: operators keep signing in with their provider. The provider's ID token is turned
  into a Keycloak token by the JWT authorization grant
  ([RFC 7523](https://www.rfc-editor.org/rfc/rfc7523); a preview feature of Keycloak 26.5 and
  later) and then exchanged. The app still keeps the operator's refresh token (of that provider).

If Keycloak refuses or cannot be reached the call fails with `delegation.refused` or
`delegation.unavailable`; the upstream's shared credential is never used instead.

## Config keys

| Variable                                   | Value                                                                                                                                  |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_DELEGATION_ADAPTERS`                   | Include `keycloak`.                                                                                                                    |
| `IP_DELEGATION_KEYCLOAK_URL`               | The realm URL, such as `https://auth.example.internal/realms/ops`.                                                                     |
| `IP_DELEGATION_KEYCLOAK_CLIENT_ID`         | The exchange client's id.                                                                                                              |
| `IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV` | The NAME of the variable holding that client's secret.                                                                                 |
| `IP_DELEGATION_KEYCLOAK_MODE`              | `standard` (default) or `jwt-grant`.                                                                                                   |
| `IP_DELEGATION_KEYCLOAK_TIMEOUT_MS`        | Request timeout, 100 to 60000. Default 5000.                                                                                           |
| `IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS`     | Optional. `<agent key id>=<client id>:<SECRET_ENV_NAME>`, comma separated: an agent's own client, whose token becomes the `act` claim. |
| `IP_OIDC_KEEP_REFRESH_TOKEN`               | Must be `on` with this adapter (the app keeps each operator's refresh token).                                                          |
| `IP_SESSION_TOKEN_KEY_ENV`                 | The NAME of the variable holding the key that encrypts stored refresh tokens: 32 bytes, as 64 hex characters or base64.                |

Refresh tokens are stored only encrypted (AES-256-GCM), never logged, and dropped when the session
ends. Token values, secrets and keys are never written to the audit log; an entry holds the token id,
audience and expiry.

## Example

```sh
IP_OIDC_ISSUER=https://auth.example.internal/realms/ops
IP_OIDC_KEEP_REFRESH_TOKEN=on
IP_SESSION_TOKEN_KEY_ENV=IP_SESSION_TOKEN_KEY
IP_DELEGATION_ADAPTERS=keycloak
IP_DELEGATION_KEYCLOAK_URL=https://auth.example.internal/realms/ops
IP_DELEGATION_KEYCLOAK_CLIENT_ID=infra-plane-exchange
IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV=IP_DELEGATION_KEYCLOAK_SECRET
```

```yaml
upstreams:
  - name: wiki
    url: http://wiki.example.internal/mcp
    delegation:
      adapter: keycloak
      audience: wiki
      scopes: [wiki.read]
```

## Keycloak setup

1. **Realm and broker.** In the realm, add your existing provider under Identity providers (the
   broker) and make it the default sign-in, so operators reach it through Keycloak. For `jwt-grant`,
   add the provider as an identity provider with the JWT authorization grant allowed.
2. **Sign-in client.** The client behind `IP_OIDC_CLIENT_ID` (confidential, standard flow) with the
   redirect URI of infra-plane; give it the `offline_access` scope if refresh tokens should outlast
   the SSO session.
3. **Exchange client.** Create a confidential client (`infra-plane-exchange` above) with
   standard token exchange enabled, and its secret in the variable named above. Allow it to exchange
   for each upstream's audience client.
4. **Audience.** For each upstream add an audience mapper (or a client scope with an audience mapper)
   so the exchanged token's `aud` is the `audience` in the upstream's `delegation`.
5. **Agent clients (optional).** One client per agent key for `IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS`.

## Operator sign-in

For `standard` mode an operator must sign in again once after the adapter is turned on, so the app
receives a refresh token. When a call needs a token for an operator who has none (never signed in,
or the refresh token was revoked or expired), the call fails with `delegation.unavailable` and the
Inbox shows "An operator needs to sign in again for their agents' delegated calls". It clears when they sign in again.

## How to verify

1. Sign in to infra-plane; Settings, MCP servers, "Callers and delegation" lists `keycloak`.
2. Call a tool of the upstream; its log shows a bearer token with `aud` = the audience, the operator
   as `sub` and the agent in `act`.
3. Sign the operator out everywhere and call again: `delegation.unavailable`, an Inbox item, and no
   call reached the upstream.
