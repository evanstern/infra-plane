---
id: TASK-208
title: 'Sandbox: container adapter with gVisor'
status: In Progress
assignee: []
created_date: '2026-12-16T23:29:55Z'
updated_date: '2026-12-17T19:35:40Z'
labels:
  - agent-gateway
  - stage-2
  - sandbox
dependencies:
  - TASK-207
priority: low
ordinal: 186000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A Podman or Docker adapter for the sandbox port, running with gVisor for stronger isolation.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The container adapter passes the sandbox contract tests
- [x] #2 Its doc page explains setup and how to verify gVisor is in use
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 186 (specs/186-sandbox-container-gvisor). Dispatch sonnet-implementer. 209 is cut from this branch (shared runner). Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
