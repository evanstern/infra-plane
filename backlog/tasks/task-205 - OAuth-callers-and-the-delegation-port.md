---
id: TASK-205
title: OAuth callers and the delegation port
status: Done
assignee: []
created_date: '2026-12-16T23:29:44Z'
updated_date: '2026-12-17T16:11:41Z'
labels:
  - agent-gateway
  - stage-2
  - identity
dependencies:
  - TASK-201
priority: medium
ordinal: 183000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
An OAuth caller-auth adapter with protected-resource metadata. A delegation port for on-behalf-of credentials, opt-in, with self-issued, Keycloak and fake adapters; the credential broker stays for non-OAuth targets. Check first whether the identity provider needs operators to sign in through it for standard token exchange.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 OAuth callers are accepted with protected-resource metadata published
- [x] #2 Delegation is off by default and on per upstream in config
- [x] #3 Self-issued, Keycloak and fake adapters each have a doc page with a working example
- [x] #4 The subject-token question is answered in the spec before build
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0135 + spec 180 (specs/180-oauth-callers-delegation). Subject-token route decided by Evan 2026-12-17 03:34Z (sign in through Keycloak brokering the existing provider; JWT-grant mode also supported). Branch built on top of TASK-204 (both change gateway upstream fields and the relay). Dispatch sonnet-implementer. Gate, PR after 204 merges, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= from implementer reports. Second dispatch moved token minting after every refusal check (bundle, rate limit, hooks, Cedar). Third merged main (204 squash recorded with -s ours, then 206).

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
OAuth callers and delegation (ADR-0135, spec 180): an oauth caller-auth adapter (packages/caller-auth-oauth, jose; issuer/audience/expiry checks, upstreams claim) chained with agent keys; RFC 9728 protected-resource metadata and WWW-Authenticate on 401. DelegationPort in the gateway with fake, self-issued (ES256, act claim, JWKS) and keycloak (standard exchange with operators signing in through Keycloak; jwt-grant mode) adapters; opt-in per upstream, fail closed, minted only after all refusal checks, audited by token id. Operator refresh tokens kept encrypted when enabled; agent keys act for their owner; delegation.sign_in_needed Inbox item. Settings delegation per upstream and a Callers and delegation card. Docs under docs/identity, help note delegation.
<!-- SECTION:FINAL_SUMMARY:END -->
