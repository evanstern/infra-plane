---
id: TASK-28
title: 'Release workflow: build each architecture natively and skip doc-only pushes'
status: In Progress
assignee: []
created_date: '2026-12-10T04:53:00Z'
updated_date: '2026-12-10T04:55:00Z'
labels:
  - ci
  - deployment
dependencies: []
priority: high
ordinal: 27000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Goal: make .github/workflows/release.yml fast and cheap. Today one ubuntu-latest job builds linux/amd64 and linux/arm64 under QEMU; the first push-to-main run (48466875249) ran more than 80 minutes, mostly the arm64 pnpm install and tsc under emulation. Every board-sync push to main queues another full rebuild. Build each architecture on its native runner, merge the digests into the same tags, and skip pushes that change only docs, specs and the board. Tag pushes always build.

Spec: specs/020-native-arch-release
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each architecture builds on its native runner (ubuntu-latest for amd64, ubuntu-24.04-arm for arm64) with no QEMU step
- [ ] #2 Per-architecture digests merge with docker buildx imagetools create into exactly the tags metadata-action produced before: main and sha-<short> on main pushes; semver and latest on v* tags
- [ ] #3 Each architecture keeps its own gha cache scope
- [ ] #4 A push to main that changes only backlog/**, docs/**, specs/** or **/*.md does not run the release workflow; tag pushes always run
- [ ] #5 A new ADR records the paths-ignore change to ADR-0016's one-image-per-merge rule, and docs/deploy.md describes it
- [ ] #6 After merge, a run on main publishes a multi-arch :main (imagetools inspect shows linux/amd64 and linux/arm64) and its wall time is recorded
- [ ] #7 Spec phase: User Story 1 - A merge to main publishes both architectures quickly (Priority: P1)
- [ ] #8 Spec phase: User Story 2 - Doc-only pushes do not rebuild (Priority: P1)
- [ ] #9 Spec phase: Paperwork
- [ ] #10 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by a side session for the operator's homelab deploy. Worktree deviation: nested under the session worktree (.claude/worktrees/<session>/.worktrees/task-28) because the harness refuses writes under the root's .worktrees/.

Advisor: phase=unscheduled-pre-spec served=claude-fable-5-2 outcome=adopted
<!-- SECTION:NOTES:END -->
