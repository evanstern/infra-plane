---
id: TASK-31
title: Adopt Turborepo over the pnpm workspace
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-10T19:19:59Z'
updated_date: '2026-12-10T19:57:28Z'
labels:
  - architecture
  - tooling
dependencies: []
priority: medium
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0020 item 1. Per-package build, typecheck, test and lint scripts; turbo.json task graph; root scripts and CI call turbo run; split root Vitest and tsconfig.test.json per package. No remote cache. Decision record: docs/decisions/task-30-chat-stack-and-monorepo.md.

Spec: specs/024-turborepo
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 pnpm check runs through turbo run and passes in CI with every gate it runs today
- [ ] #2 Test totals are unchanged against main (local without a container runtime: 996 passed, 36 skipped; CI totals compared run to run)
- [ ] #3 A second pnpm check with no change restores every task from the cache
- [ ] #4 The image builds and the e2e job is green
- [ ] #5 Spec phase: User Story 1 - pnpm check runs through Turborepo (Priority: P1)
- [ ] #6 Spec phase: User Story 2 - Unchanged work is skipped (Priority: P1)
- [ ] #7 Spec phase: User Story 3 - CI and the image build use the same graph (Priority: P2)
- [ ] #8 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
One dispatch (sonnet) covering phases 1-4 of specs/024-turborepo, a recorded grouping call: the phases share the same configuration files. Orchestrator then verifies check, compares CI test totals with main, opens the PR and merges when the four checks are green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-10: claimed under docs/design/chat-monorepo-sweep-2026-12-10-runbook.md (signed off by the operator). Spec 024.
<!-- SECTION:NOTES:END -->
