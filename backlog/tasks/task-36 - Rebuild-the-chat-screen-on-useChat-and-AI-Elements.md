---
id: TASK-36
title: Rebuild the chat screen on useChat and AI Elements
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-10T19:20:03Z'
updated_date: '2026-12-10T22:27:14Z'
labels:
  - qa
  - web
  - design
dependencies:
  - TASK-33
  - TASK-35
priority: medium
ordinal: 35000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0018 and ADR-0019. Design rounds first (layout is the operator's pick), then a spec: useChat with a transport to the API, AI Elements patterns (Radix variant) in packages/ui restyled to Signal, citation chip extended per ADR-0010, spec 019 accessibility kept; qa-stream.ts is removed. Decision record: docs/decisions/task-30-chat-stack-and-monorepo.md.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Design round 1 opened 2026-12-10 on the operator's word. Brief: docs/design/chat/round-1/BRIEF.md. Three static layout options (A Column, B Evidence pane, C History rail), same fixture and states, Signal tokens, AI Elements anatomy. No spec until the operator picks.
<!-- SECTION:NOTES:END -->
