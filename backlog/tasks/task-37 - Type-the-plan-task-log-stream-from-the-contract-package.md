---
id: TASK-37
title: Type the plan task-log stream from the contract package
status: To Do
assignee: []
created_date: '2026-12-10T20:52:28Z'
labels:
  - contracts
  - web
dependencies: []
priority: low
ordinal: 36000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in TASK-32: the plan task-log SSE events (line, truncated, end) read in apps/web/app/routes/plans.$id.tsx are still hand-typed and cast; they are neither an API response body nor a Q&A event, so spec 025 did not cover them. Add schemas to packages/contracts and validate frames as the Q&A stream does (ADR-0021).
<!-- SECTION:DESCRIPTION:END -->
