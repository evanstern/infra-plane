---
id: TASK-33
title: Create packages/ui and packages/config from the web app
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-10T19:20:01Z'
updated_date: '2026-12-10T20:56:26Z'
labels:
  - architecture
  - web
dependencies:
  - TASK-31
priority: medium
ordinal: 32000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0019 and ADR-0020. Move the shadcn primitives, the Signal design-system components and the tokens into packages/ui; shared TypeScript, Vitest and Biome configuration into packages/config. No visual change; pnpm tokens and contrast pairs still pass. Decision record: docs/decisions/task-30-chat-stack-and-monorepo.md.

Spec: specs/026-ui-config-packages
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Primitives, design-system components and tokens live in packages/ui and apps/web imports them; the built client CSS rule set is unchanged
- [ ] #2 Shared TypeScript, Vitest and Biome settings live in packages/config and every package extends them
- [ ] #3 pnpm check and e2e are green in CI with e2e specs unchanged; test totals unchanged in sum
- [ ] #4 Spec phase: User Story 1 - The web app renders from packages/ui (Priority: P1)
- [ ] #5 Spec phase: User Story 2 - Shared configuration lives in packages/config (Priority: P2)
- [ ] #6 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Two sonnet dispatches: phase 1 (packages/ui); phases 2-3 grouped (packages/config and polish), a recorded grouping call.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-10: claimed under the sweep runbook after PR #31 merged.
<!-- SECTION:NOTES:END -->
