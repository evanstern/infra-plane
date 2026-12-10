---
id: TASK-34
title: Split apps/server into apps/api, apps/mcp and a composition root
status: To Do
assignee: []
created_date: '2026-12-10T19:20:01Z'
labels:
  - architecture
  - server
dependencies:
  - TASK-32
priority: medium
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0020 items 2 to 4. api and mcp become workspace packages that each export a request handler; apps/server builds the adapters and mounts api, mcp and web in one process. One image, Hono stays, no behaviour change. Decision record: docs/decisions/task-30-chat-stack-and-monorepo.md.
<!-- SECTION:DESCRIPTION:END -->
