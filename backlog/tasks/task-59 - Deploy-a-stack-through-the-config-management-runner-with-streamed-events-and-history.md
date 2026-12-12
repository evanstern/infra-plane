---
id: TASK-59
title: >-
  Deploy a stack through the config-management runner, with streamed events and
  history
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T01:31:35Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-45
ordinal: 58000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator deploys a stack through the gate: the plan shows what will change, apply streams the runner's events, and each deploy is recorded with a rollback to the previous version.

**Scope (from the design research feature map):**
- One-click deploy through the realm's deploy playbook, with streamed runner events (D1).
- Deploy history with rollback (D8).

**Builds on:** the write gate and task-log streaming from slice 1, the container inventory (TASK-45).

**New ports or adapters:** a config-management runner port and an ansible-runner adapter.

**Open questions for the spec:**
- What the plan step shows: a check-mode diff, or the compose diff only.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Phase 1: contracts, deploy-runner port, desired-state revisions
- [ ] #2 Phase 2: fake, ansible/compose/script exec runners, iac-dir git revisions
- [ ] #3 Phase 3: stack gate family, deploy records, operations, inbox kind, redaction
- [ ] #4 Phase 4: config, wiring, routes
- [ ] #5 Phase 5: Deploy action, previews, history with rollback
- [ ] #6 Phase 6: e2e and docs per runner; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec set at specs/058-deploy-stack (orchestrator-authored on the operator's 2026-12-12 answer 'Yes, all four'). Builds after TASK-48 (desired-state port) and TASK-47 (blast radius) merge. Writes built and tested against fakes only (W2-OC-3).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Stack page: a Deploy action that makes a plan, deploy history with rollback on the Changes tab, and streamed runner events on the plan page (docs/design/product/SPEC.md sections 7.2, 8.1, 14.3). Uses the Diff view from TASK-101 (docs/design/design-system/additions-proposal.md section 4.4).

Spec: specs/058-deploy-stack. Operator 2026-12-12 01:13Z: 'Yes, all four' (runner port: ansible-runner, compose, script; plan shows every preview the runner offers).
<!-- SECTION:NOTES:END -->
