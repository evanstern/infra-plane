---
id: TASK-205
title: OAuth callers and the delegation port
status: In Progress
assignee: []
created_date: '2026-12-16T23:29:44Z'
updated_date: '2026-12-17T13:35:07Z'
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
- [ ] #1 OAuth callers are accepted with protected-resource metadata published
- [ ] #2 Delegation is off by default and on per upstream in config
- [ ] #3 Self-issued, Keycloak and fake adapters each have a doc page with a working example
- [ ] #4 The subject-token question is answered in the spec before build
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0135 + spec 180 (specs/180-oauth-callers-delegation). Subject-token route decided by Evan 2026-12-17 03:34Z (sign in through Keycloak brokering the existing provider; JWT-grant mode also supported). Branch built on top of TASK-204 (both change gateway upstream fields and the relay). Dispatch sonnet-implementer. Gate, PR after 204 merges, merge on green.
<!-- SECTION:PLAN:END -->
