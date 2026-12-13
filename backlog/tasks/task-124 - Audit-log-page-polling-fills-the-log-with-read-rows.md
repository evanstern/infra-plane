---
id: TASK-124
title: 'Audit log: page polling fills the log with read rows'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T05:22:00Z'
updated_date: '2026-12-12T21:29:48Z'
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
- [x] #1 An open page that reloads on a timer does not add one audit row for each reload
- [x] #2 Every change, approval, refusal and apply is still written to the audit log
- [x] #3 The audit view shows changes and decisions first, and can show routine reads on request
- [x] #4 If the rule for which reads are audited changes, an ADR records the new rule
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/101-audit-polling-reads: kind field on audit rows, successful repeated reads written once per window (IP_AUDIT_READ_WINDOW_SEC, default 600), audit view defaults to changes and decisions, ADR-0085 amends ADR-0009. Read rule asked by decision card (W4-OC-1); built on the recommended option.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator chose 'Write repeated reads once' (decision card 2026-12-12 21:14Z); ADR-0085 amends ADR-0009.

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Dispatch: tier=haiku pinned=haiku served=claude-haiku-5-5

Dispatch: tier=haiku pinned=haiku served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Audit rows carry kind read|change (registry effect class; UI wrapper by method with overrides for look-only POSTs; other callers change). A read's allowed and succeeded rows are written once per actor, surface, via, tool, target and args per window (IP_AUDIT_READ_WINDOW_SEC, default 600, 0 = every read); refusals, failures and changes always written. Audit page Show control defaults to Changes and decisions; kind filter on API and query_audit. ADR-0085 amends ADR-0009. pnpm check 332/332; e2e audit-kind passes.
<!-- SECTION:FINAL_SUMMARY:END -->
