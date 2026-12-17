# Deviations from the spec (TASK-205)

1. **The Inbox kind is derived.** `delegation.sign_in_needed` is built from open `delegation-signin`
   records (a new record type, written when a subject token cannot be had) and heals itself: a newer
   live session holding a refresh token for that operator clears it. Its pill reuses
   `Run/input-required`, so the status-table count in `e2e/gallery.spec.ts` is unchanged.
2. **Adapters are chosen by `IP_DELEGATION_ADAPTERS`.** The spec named per-adapter keys only; a
   comma-separated list makes "nothing on by assumption" explicit and lets a file upstream naming an
   adapter that is off stop start-up. Added keys beyond the spec: `IP_DELEGATION_KEYCLOAK_AGENT_CLIENTS`
   (`<agent key id>=<client id>:<SECRET_ENV>`), `IP_DELEGATION_KEYCLOAK_MODE`,
   `IP_DELEGATION_KEYCLOAK_TIMEOUT_MS`, `IP_OIDC_KEEP_REFRESH_TOKEN` (the keycloak adapter requires
   `on`) and `IP_SESSION_TOKEN_KEY_ENV` (the NAME of the variable holding the 32-byte key, 64 hex
   characters or base64, that seals refresh tokens).
3. **Check on a delegation upstream returns an error.** Settings "Check" has no caller to act for,
   so it says it cannot send one rather than using the shared credential.
4. **`extCatalog()` without a caller** for a delegation upstream is unreachable unless a caller's
   call already cached the tool list; `callExt` passes the caller. The tool-list cache is shared
   across callers.
5. **Tokens are minted after every refusal check.** The relay asks the broker only when the upstream
   is really called: after caller auth, bundle membership, the rate limit, request hooks and the
   Cedar decision, immediately before the send. A call any of them refuses issues no credential and
   its audit row carries no `delegation` block. The one earlier exchange is a call that must read the
   upstream first (a 2026 `server/discover`, or a tool list that a policy or the search tool needs):
   that read is an upstream call and carries the caller's token. Cedar's `context.delegated` is set
   for `ext.*` actions only.
6. **The `fake` delegation adapter lives in `packages/gateway/src/delegation-fake.ts`**, not a
   separate package (it has no dependency, and the contract suite needs it).
7. **OAuth caller identity.** The caller id is `oauth:<sub>`; the audit actor is `agent` with
   `keyId = caller.id`. The accepted audience is the configured one or the endpoint's own resource
   URL (passed in through the auth context).
8. **Metadata is served for any valid-slug name** (no registry lookup), so it does not reveal which
   servers exist. `/.well-known/jwks.json` answers 404 when no adapter signs.
9. **Keycloak token lifetime** is capped to the upstream's `ttlSeconds`. Token id is `jti`, or
   `kc-<24 hex of sha256>` when the token has none.
10. **`GatewayCaller.subject` for an agent key** is the key's `createdBy` (the operator's OIDC
    subject). `jwt-grant` mode needs the provider's ID token, which it gets through the same stored
    refresh token.
11. **Settings.** The status card reads a new owner-only `GET /api/gateway-callers`
    (`GatewayCallerAuthStatus`, no secret), since `ApiConfig` carried none of this. Removing a delegation
    in the form drops only the app record's; one supplied by the file stays the file's.
12. **Commit split.** T002 also holds the relay and the protected-resource-metadata mount function with
    its tests; T003 holds only the three mount files (`app.ts`, `gateway-app.ts`, `index.ts`).
13. **`pnpm install --offline` failed** (`ERR_PNPM_NO_OFFLINE_META` for `jose`); `--prefer-offline`
    resolved it from the lockfile and the store.
