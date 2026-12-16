---
id: TASK-205
title: OAuth callers and the delegation port
status: To Do
assignee: []
created_date: '2026-12-16T23:29:44Z'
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
