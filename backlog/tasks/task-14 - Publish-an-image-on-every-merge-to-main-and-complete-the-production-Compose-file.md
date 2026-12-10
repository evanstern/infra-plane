---
id: TASK-14
title: >-
  Publish an image on every merge to main and complete the production Compose
  file
status: Done
assignee: []
created_date: '2026-12-10T03:23:00Z'
updated_date: '2026-12-10T05:05:00Z'
labels:
  - deployment
  - ci
dependencies: []
priority: high
ordinal: 13000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Goal: let a homelab host track main continuously (operator decision 2026-12-09: pull timer on the host, see the homelab board). Today release.yml publishes only on v* tags and has never run; GHCR has no package. deploy/compose.yaml passes no IP_LLM_*, IP_AKASHIC_*, IP_SOURCE_DEADLINE_MS or IP_QA_MAX_TURNS, and hard-codes IP_HYPERVISOR=proxmox, so slice 2 cannot run from it. A new ADR records the main-branch image channel, because ADR-0014 names releases only.

Spec: specs/008-main-image-channel
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A new ADR records the main-branch image channel and its tags, and states how it relates to ADR-0014
- [x] #2 Each push to main publishes a multi-arch image tagged main and sha-<short> to GHCR; version tags still publish as before
- [x] #3 The GHCR package is public and an anonymous docker pull of :main succeeds (operator flips visibility if needed)
- [x] #4 deploy/compose.yaml passes every slice-2 variable (LLM, judge model, Akashic URL and token file, source deadline, max turns) and takes IP_HYPERVISOR from the environment
- [x] #5 deploy/.env.example and docs/deploy.md cover the new variables; the check-denylist and gitleaks gates pass
- [x] #6 Spec phase: User Story 1 - Publish an image on every merge to main (Priority: P1)
- [x] #7 Spec phase: User Story 2 - The production Compose file runs every built feature (Priority: P1)
- [x] #8 Spec phase: User Story 3 - The operator knows what each channel costs (Priority: P2)
- [x] #9 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Consumer: homelab board TASK-138 (production stack) and TASK-137 (pull timer) depend on this.

Claimed 2026-12-09 by the prod-deploy sweep (docs/design/prod-deploy-sweep-2026-12-09-runbook.md). Worktree deviation: nested under the session worktree (.claude/worktrees/<session>/.worktrees/task-14) because the harness refuses writes under the root's .worktrees/.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

spec-bridge sync: User Story 1 - Publish an image on every merge to main (Priority: P1): 3/3 · User Story 2 - The production Compose file runs every built feature (Priority: P1): 5/5 · User Story 3 - The operator knows what each channel costs (Priority: P2): 3/3 · Polish & Cross-Cutting Concerns: 2/2 — status In Progress → Done

ACs #2 and #3 (publish on a main push; public package with an anonymous pull) can be proven only after merge. The orchestrator verifies them post-merge (runbook OC-2) and ticks them on the next sweep branch.

AC #2 and #3 proven 2026-12-10 by release run 48476355919 (TASK-28): main and sha-a3cc42e published as one multi-arch index (linux/amd64, linux/arm64). An anonymous registry token fetched the :main manifest with HTTP 200, so the package is public.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (User Story 1 - Publish an image on every merge to main (Priority: P1): 3/3 · User Story 2 - The production Compose file runs every built feature (Priority: P1): 5/5 · User Story 3 - The operator knows what each channel costs (Priority: P2): 3/3 · Polish & Cross-Cutting Concerns: 2/2). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
