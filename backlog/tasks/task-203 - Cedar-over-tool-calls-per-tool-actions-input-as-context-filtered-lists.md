---
id: TASK-203
title: 'Cedar over tool calls: per-tool actions, input as context, filtered lists'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:37Z'
updated_date: '2026-12-17T05:15:49Z'
labels:
  - agent-gateway
  - stage-2
  - policy
dependencies:
  - TASK-201
priority: high
ordinal: 181000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Generate one Cedar action per tool from the operation registry, pass the validated tool input as context.input and turn taint as context, filter tools/list by policy, and add a log-only mode for new policies. Amends ADR-0100.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Policies can name a tool and read its arguments
- [ ] #2 tools/list shows only the tools a caller may call
- [ ] #3 A policy in log-only mode records would-deny decisions without blocking
- [ ] #4 Decisions name the deciding policy ids in audit and spans
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0133 (Proposed, operator to accept) + spec 172 (specs/172-cedar-tool-calls). Dispatch sonnet-implementer. Gate, PR, merge on green once ADR-0133 is accepted.
<!-- SECTION:PLAN:END -->
