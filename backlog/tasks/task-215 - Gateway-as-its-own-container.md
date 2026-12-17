---
id: TASK-215
title: Gateway as its own container
status: To Do
assignee: []
created_date: '2026-12-16T23:30:21Z'
labels:
  - agent-gateway
  - stage-3
  - gateway
dependencies:
  - TASK-201
  - TASK-202
  - TASK-203
priority: medium
ordinal: 193000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
When the first agent outside infra-plane uses the gateway as its front door, run the gateway as its own container, register infra-plane as an upstream, and supersede ADR-0012 decision 2. Add a security-zone deployment recipe.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The gateway runs as its own container with infra-plane as an upstream
- [ ] #2 A new ADR supersedes ADR-0012 decision 2
- [ ] #3 Two audit chains are joined by trace id on the Audit page
- [ ] #4 A deployment recipe documents the security zones
<!-- AC:END -->
