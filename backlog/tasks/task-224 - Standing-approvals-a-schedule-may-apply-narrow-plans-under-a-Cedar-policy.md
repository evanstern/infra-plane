---
id: TASK-224
title: 'Standing approvals: a schedule may apply narrow plans under a Cedar policy'
status: To Do
assignee: []
created_date: '2026-12-17T22:35:09Z'
labels:
  - skill-jobs
dependencies:
  - TASK-218
ordinal: 202000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137 decisions 5 and 6. Plan actions declare standingApprovable and an evidence schema (destructive actions cannot). Operator grants a schedule a standing approval in Settings: a Cedar policy with principal the schedule, action the plan action's approve, conditions on context.plan evidence; never matches a tainted turn. New grants start log-only (would-approve recorded, plan still waits); operator promotes. Expiry (90 days default), per-run cap, revoke, IP_STANDING_APPROVALS=off. Matching plans are approved then applied as two audited gate calls; entries name the schedule, the granting operator and the policy id; Inbox and run page show 'applied by standing approval' with Undo where the action has one.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A destructive action cannot declare standingApprovable (start-up refusal)
- [ ] #2 A new grant only records would-approve until promoted
- [ ] #3 Expiry, cap, revoke and the kill switch each stop an apply (tests)
- [ ] #4 Audit entries name schedule, granting operator and policy id
<!-- AC:END -->
