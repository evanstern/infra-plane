---
id: TASK-32
title: 'Create packages/contracts: zod schemas, error registry and envelope'
status: To Do
assignee: []
created_date: '2026-12-10T19:20:00Z'
labels:
  - architecture
  - contracts
dependencies:
  - TASK-31
priority: medium
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0021. One leaf package depending only on zod: wire schemas for the API, the Q&A stream and MCP tools; the public error-code registry and HTTP error envelope; abstain and level-3 reason enums. The web app stops mirroring core types by hand; the boundary check allows core to import contracts only. Decision record: docs/decisions/task-30-chat-stack-and-monorepo.md.
<!-- SECTION:DESCRIPTION:END -->
