---
id: TASK-31
title: Adopt Turborepo over the pnpm workspace
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-10T19:19:59Z'
updated_date: '2026-12-10T20:06:50Z'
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
- [x] #3 A second pnpm check with no change restores every task from the cache
- [ ] #4 The image builds and the e2e job is green
- [x] #5 Spec phase: User Story 1 - pnpm check runs through Turborepo (Priority: P1)
- [x] #6 Spec phase: User Story 2 - Unchanged work is skipped (Priority: P1)
- [x] #7 Spec phase: User Story 3 - CI and the image build use the same graph (Priority: P2)
- [x] #8 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
One dispatch (sonnet) covering phases 1-4 of specs/024-turborepo, a recorded grouping call: the phases share the same configuration files. Orchestrator then verifies check, compares CI test totals with main, opens the PR and merges when the four checks are green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-10: claimed under docs/design/chat-monorepo-sweep-2026-12-10-runbook.md (signed off by the operator). Spec 024.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

2026-12-10: sonnet dispatch ran spec 024 phases 1-4 (commits 7c9e687..1eb3823); haiku dispatch applied a review fix (817bb4b: web tests depend on the web build, or ssr.test.ts silently skips 3 tests). served= is each implementer's own report; this host exposes no subagent transcript. Local evidence without a container runtime: 58 of 59 tasks green, only store-postgres#test fails (baseline); 999 passed / 33 skipped with the web build present (baseline 996/36 was measured without it; total 1032 unchanged); second run 58 cached; five-fault bite table in the implementer report (lint pkg, lint root, typecheck pkg/server/web, failing test, boundaries, tokens all exit nonzero). Deviations from plan: typecheck and test depend on ^build so upstream source changes invalidate dependents; lint:root uses biome.root.json because the CLI rejects negated paths. turbo 2.11.14; actions/cache v6.1.0 pinned by SHA.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

CI fix dee1afd: Biome ignores .turbo (CI wrote the cache into the repo root and lint:root formatted it).
<!-- SECTION:NOTES:END -->
