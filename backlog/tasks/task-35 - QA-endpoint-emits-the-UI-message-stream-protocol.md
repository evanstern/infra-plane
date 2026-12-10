---
id: TASK-35
title: Q&A endpoint emits the UI message stream protocol
status: To Do
assignee: []
created_date: '2026-12-10T19:20:02Z'
labels:
  - qa
  - server
dependencies:
  - TASK-32
  - TASK-34
priority: medium
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0018. POST /api/qa/turns keeps its semantics and emits the AI SDK UI message stream (mapping table in the ADR) from an emitter in the API app; the core keeps its domain events and MCP parity (spec 017) holds; spec 014 lifecycle behaviour is re-proved; errors carry shared codes. Decision record: docs/decisions/task-30-chat-stack-and-monorepo.md.
<!-- SECTION:DESCRIPTION:END -->
