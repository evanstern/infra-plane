---
id: TASK-124
title: 'Audit log: page polling fills the log with read rows'
status: To Do
assignee: []
created_date: '2026-12-12T05:22:00Z'
labels:
  - debt
  - web
dependencies: []
priority: medium
ordinal: 120000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator feedback 2026-12-12, live test 8, while a VM backup was applying. The plan page reloads the plan every 2 seconds while a change applies (apps/web/app/routes/plans.$id.tsx). Each reload is written to the audit log as a get_plan row. In the first 3 minutes of the backup the log gained 90 get_plan rows, beside 3 rows for the approval and the apply. Over the whole evening the log held 1778 rows; about 40 were changes or decisions and at least 628 were routine reads by open pages. The rows that matter are hard to find, and the hash chain grows with rows that record no decision.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An open page that reloads on a timer does not add one audit row for each reload
- [ ] #2 Every change, approval, refusal and apply is still written to the audit log
- [ ] #3 The audit view shows changes and decisions first, and can show routine reads on request
- [ ] #4 If the rule for which reads are audited changes, an ADR records the new rule
<!-- AC:END -->
