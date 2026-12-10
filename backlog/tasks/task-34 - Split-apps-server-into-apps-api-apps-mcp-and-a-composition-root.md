---
id: TASK-34
title: Split apps/server into apps/api, apps/mcp and a composition root
status: Done
assignee:
  - '@claude'
created_date: '2026-12-10T19:20:01Z'
updated_date: '2026-12-10T21:30:06Z'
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
- [x] #1 apps/api and apps/mcp exist and export request handlers; apps/server only composes; one process and one image
- [x] #2 The boundary check stops api and mcp importing an adapter, each other, the server or the web
- [x] #3 pnpm check and e2e are green in CI with no assertion changed; test totals unchanged in sum
- [x] #4 Spec phase: User Story 1 - Three packages, one process, same behaviour (Priority: P1)
- [x] #5 Spec phase: User Story 2 - The boundaries are enforced (Priority: P1)
- [x] #6 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
One sonnet dispatch covering phases 1-3 of specs/027-server-split, a recorded grouping call: the phases touch the same files.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-10: claimed under the sweep runbook after PR #32 merged.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Sonnet dispatch ran phases 1-3 grouped (commits 7d39261..862c9cc): apps/api exports createApiApp and createAuthApp plus the session and error helpers; apps/mcp exports createMcpHandler(services, { sessionCookieName }); apps/server composes. Narrow ApiServices and McpServices, asserted assignable from AppServices at type level. Deviation accepted in review: the read-model helpers the MCP tools shared with API route files (vmJson, planJson, auditEntryJson, parseAuditQuery, runAuditQuery, currentInventory, listVmSnapshots) moved to packages/core/src/app/surface-views.ts, next to citationView, because neither app may import the other. No McpEnv (services come through the closure). Dockerfile copies apps/*/dist. Dev-server smoke from dist: healthz 200, /api 401 envelope, /mcp 401. Haiku dispatch added a regression test from review (51ab795): the agent-key refusal's audit entry records the full mounted path; proven to bite. Local: server 217 tests, other packages unchanged. served= from each implementer's report.

CI evidence (PR #33, head 1741476): check, gitleaks and deny-list green; 79/79 turbo tasks; test totals 1167 passed, 4 skipped = main's 1166 passed, 4 skipped plus the one new agent-key refusal regression test.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Split packages/server into apps/api (createApiApp, createAuthApp), apps/mcp (createMcpHandler) and apps/server as the composition root; one process and one image as before (ADR-0020). Shared read models moved to packages/core/src/app/surface-views.ts so api and mcp do not import each other. Boundary check extended and proven to bite. No behaviour change: CI totals equal main plus one new regression test. PR #33.
<!-- SECTION:FINAL_SUMMARY:END -->
