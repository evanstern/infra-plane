---
id: TASK-28
title: 'Release workflow: build each architecture natively and skip doc-only pushes'
status: Done
assignee: []
created_date: '2026-12-10T04:53:00Z'
updated_date: '2026-12-10T05:05:00Z'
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
- [x] #1 Each architecture builds on its native runner (ubuntu-latest for amd64, ubuntu-24.04-arm for arm64) with no QEMU step
- [x] #2 Per-architecture digests merge with docker buildx imagetools create into exactly the tags metadata-action produced before: main and sha-<short> on main pushes; semver and latest on v* tags
- [x] #3 Each architecture keeps its own gha cache scope
- [x] #4 A push to main that changes only backlog/**, docs/**, specs/** or **/*.md does not run the release workflow; tag pushes always run
- [x] #5 A new ADR records the paths-ignore change to ADR-0016's one-image-per-merge rule, and docs/deploy.md describes it
- [x] #6 After merge, a run on main publishes a multi-arch :main (imagetools inspect shows linux/amd64 and linux/arm64) and its wall time is recorded
- [x] #7 Spec phase: User Story 1 - A merge to main publishes both architectures quickly (Priority: P1)
- [x] #8 Spec phase: User Story 2 - Doc-only pushes do not rebuild (Priority: P1)
- [x] #9 Spec phase: Paperwork
- [x] #10 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by a side session for the operator's homelab deploy. Worktree deviation: nested under the session worktree (.claude/worktrees/<session>/.worktrees/task-28) because the harness refuses writes under the root's .worktrees/.

Advisor: phase=unscheduled-pre-spec served=claude-fable-5-2 outcome=adopted

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Implementer validators: actionlint (go run, clean after an SC2046 disable on the intended word splitting), check-denylist clean (11 patterns). Commits b05fe8b, 3459aa6.

spec-bridge sync: User Story 1: 3/3 · User Story 2: 1/1 · Paperwork: 2/2 · Polish: 1/1 — status In Progress → Done

AC #6 (a multi-arch :main from a post-merge run, with its wall time) can be proven only after merge. The orchestrator verifies it and ticks it in the next board: sync commit. The same run proves TASK-14 AC #2.

Post-merge proof (2026-12-10): release run 48476355919 on merge commit a3cc42e. Attempt 1 failed in 13 s on a transient ghcr.io login EOF before any build step; attempt 2 succeeded. Wall time 2 min 20 s, first job start 05:02:32Z to merge end 05:04:52Z, queue wait excluded, cold gha cache (arm64 build 1 min 19 s, amd64 1 min 59 s, merge 18 s). Old QEMU run 48466875249 ran more than 75 minutes before it was cancelled. docker buildx imagetools inspect ghcr.io/evanstern/infra-plane:main lists linux/amd64 and linux/arm64 (plus two attestation manifests); both carry revision label a3cc42e; sha-a3cc42e resolves to the same index.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
release.yml builds amd64 on ubuntu-latest and arm64 on ubuntu-24.04-arm, pushes by digest, and merges with imagetools create into the unchanged tag set; per-platform gha cache scopes; paths-ignore skips doc-only pushes to main while tags always build. ADR-0017 records the change; docs/deploy.md says when the main channel moves.
<!-- SECTION:FINAL_SUMMARY:END -->
