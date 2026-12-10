---
id: TASK-34
title: Split apps/server into apps/api, apps/mcp and a composition root
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-10T19:20:01Z'
updated_date: '2026-12-10T21:19:17Z'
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

Spec: specs/027-server-split
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 apps/api and apps/mcp exist and export request handlers; apps/server only composes; one process and one image
- [ ] #2 The boundary check stops api and mcp importing an adapter, each other, the server or the web
- [ ] #3 pnpm check and e2e are green in CI with no assertion changed; test totals unchanged in sum
- [ ] #4 Spec phase: User Story 1 - Three packages, one process, same behaviour (Priority: P1)
- [ ] #5 Spec phase: User Story 2 - The boundaries are enforced (Priority: P1)
- [ ] #6 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
One sonnet dispatch covering phases 1-3 of specs/027-server-split, a recorded grouping call: the phases touch the same files.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-10: claimed under the sweep runbook after PR #32 merged.
<!-- SECTION:NOTES:END -->
