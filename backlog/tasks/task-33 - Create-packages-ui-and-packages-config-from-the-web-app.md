---
id: TASK-33
title: Create packages/ui and packages/config from the web app
status: Done
assignee:
  - '@claude'
created_date: '2026-12-10T19:20:01Z'
updated_date: '2026-12-10T21:15:28Z'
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
- [x] #1 Primitives, design-system components and tokens live in packages/ui and apps/web imports them; the built client CSS rule set is unchanged
- [x] #2 Shared TypeScript, Vitest and Biome settings live in packages/config and every package extends them
- [x] #3 pnpm check and e2e are green in CI with e2e specs unchanged; test totals unchanged in sum
- [x] #4 Spec phase: User Story 1 - The web app renders from packages/ui (Priority: P1)
- [x] #5 Spec phase: User Story 2 - Shared configuration lives in packages/config (Priority: P2)
- [x] #6 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Two sonnet dispatches: phase 1 (packages/ui); phases 2-3 grouped (packages/config and polish), a recorded grouping call.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-10: claimed under the sweep runbook after PR #31 merged.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 1 (T001-T008, commits 0970cd2, 90fecea): packages/ui holds the 7 primitives, 10 design-system components, utils/states/format, tokens, theme.css and contrast pairs, moved with git mv. Built client CSS is byte-identical to the baseline (422 rules, same content hash). Tests: web 209 -> 98, ui 0 -> 111, sum unchanged. Server bundle contains the UI code; ssr.test.ts ran with 0 skipped. Deviations: lib/fixtures.ts moved to packages/ui because two moved tests need it (the gallery imports it from there); theme.css carries the whole remainder of app.css to keep cascade order. Token and boundary checks cover packages/ui (faults proven). served= from the implementer's report.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 2-3 grouped (T009-T012, commits 7db67de..4aa831e): packages/config holds tsconfig/base.json, tsconfig/test.json, vitest/shared.ts and biome/base.json; every package extends them through a workspace devDependency. tsc --showConfig byte-identical before and after for a library and the server; Biome and Vitest counts unchanged apart from the files this task adds. Turbo invalidation proven for the TypeScript, Vitest and Biome files (17 of 17 packages each). Deviations: root biome.json includes '**/*' instead of '**' (same file counts); the boundary check exempts the single @infra-plane/config devDependency in core, contracts and ui (a source import of it is still a violation). served= from the implementer's report.

CI on f6b93be: check, e2e, gitleaks and deny-list green; 1166 passed, 4 skipped (main before this task: 1155 passed, 4 skipped). e2e specs unchanged.

The CI total rose from 1155 to 1166 because TASK-15 (PR #30) merged into main meanwhile and CI tests the merge: hypervisor-proxmox +3, server +8, all from TASK-15. Per-package counts otherwise match main. origin/main merged into the branch.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
packages/ui now holds the shadcn primitives, the Signal design-system components, their helpers, the tokens and theme mapping (spec 026, ADR-0019/0020); apps/web imports them and the built client CSS is byte-identical. packages/config holds the shared TypeScript, Vitest and Biome settings and every package extends them. Token and boundary checks cover the new packages. Tests only moved; totals unchanged.
<!-- SECTION:FINAL_SUMMARY:END -->
