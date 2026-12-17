# Tasks: OAuth callers and delegation (spec 180)

## Phase 1: OAuth callers

- [x] T001 Contracts: error codes `delegation.unavailable` (502), `delegation.refused` (403), upstream `delegation` field, audit `delegation` shape, Inbox kind `delegation.sign_in_needed`; Cedar `context.delegated` (regenerate the generated Cedar schema) (D4, D9)
- [x] T002 `packages/caller-auth-oauth` (jose; JWKS cache, iss/aud/exp checks, upstreams claim) + caller-auth chain with agent keys; config `IP_GATEWAY_OAUTH*` with doc-page errors (D1, SC1)
- [x] T003 RFC 9728 protected-resource metadata (root and per endpoint, bundles too) and `WWW-Authenticate` on 401 (D2, SC1)

## Phase 2: Delegation port and adapters

- [x] T004 `DelegationPort` in the gateway, contract suite, relay integration (per-upstream opt-in, token cache, fail closed, audit), fake adapter (D3, D4, D8, D9, SC2)
- [x] T005 `packages/delegation-self-issued` (ES256, act claim, JWKS at /.well-known/jwks.json, key by env-var name or ephemeral outside production) (D5)
- [x] T006 `packages/delegation-keycloak` (standard and jwt-grant modes, tested against a local fake token endpoint) (D6, SC3)
- [ ] T007 Operator refresh-token keeping in identity-oidc (opt-in, AES-256-GCM, key by env-var name), `SubjectTokenPort`, agent keys act for their owner, `delegation.sign_in_needed` Inbox item (D7)

## Phase 3: UI and docs

- [ ] T008 Settings: delegation per upstream (view and edit), OAuth callers status; web tests with findBy for loaded content
- [ ] T009 Docs (D10), ADR-0135 README row, identity layer page, full gate
