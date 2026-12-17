---
id: TASK-209
title: 'Sandbox: Firecracker microVM adapter'
status: In Progress
assignee: []
created_date: '2026-12-16T23:29:59Z'
updated_date: '2026-12-17T20:12:42Z'
labels:
  - agent-gateway
  - stage-2
  - sandbox
dependencies:
  - TASK-207
priority: low
ordinal: 187000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A Firecracker adapter for the sandbox port on a bare-metal host, the closest match to a microVM per session.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The Firecracker adapter passes the sandbox contract tests
- [x] #2 Its doc page explains host requirements and setup
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 187 (specs/187-sandbox-firecracker). Cut from task-208 (shared SandboxHostRunner + local runner). Dispatch sonnet-implementer. Gate, PR after 208, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
