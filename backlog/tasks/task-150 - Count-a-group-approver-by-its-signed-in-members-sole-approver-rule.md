---
id: TASK-150
title: Count a group approver by its signed-in members (sole-approver rule)
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-13T03:25:04Z'
updated_date: '2026-12-13T03:25:27Z'
labels:
  - authz
dependencies: []
priority: high
ordinal: 140000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A group binding counted as one more approver (ADR-0100 decision 6), so a deployment that seeds its owners from IP_OIDC_OPERATOR_GROUP never let its one operator approve their own destructive plan. That went against Evan's 2026-12-13 card answer: 'Yes, if no one else can'. ADR-0102 amends decision 6: a group counts through the people who have signed in as its members.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 otherApprovers counts the other people bound by user, plus the other signed-in people whose groups hold an approving group binding
- [x] #2 A group's only signed-in member is the sole approver of their own destructive plan; a second signed-in member is another approver
- [x] #3 ADR-0102 amends ADR-0100 decision 6; docs/authorization.md says the new rule
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: none — operator-visible fix made inline by the lane D orchestrator (about 15 lines plus a test), recorded here rather than dispatched.
<!-- SECTION:NOTES:END -->
