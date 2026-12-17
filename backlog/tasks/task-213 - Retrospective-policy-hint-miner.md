---
id: TASK-213
title: 'Retrospective: policy-hint miner'
status: Done
assignee: []
created_date: '2026-12-16T23:30:13Z'
updated_date: '2026-12-17T20:44:01Z'
labels:
  - agent-gateway
  - stage-2
  - retrospective
dependencies:
  - TASK-199
  - TASK-203
priority: low
ordinal: 191000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Suggest policy changes from evidence: repeated denials of the same request (a missing binding) and reversible plans approved unchanged every time (candidates for agent autonomy, see TASK-78). Suggestions only, never applied.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Hints cite the decisions they came from
- [x] #2 Nothing is applied without an operator editing policy
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 184 (specs/184-retro-policy-hints), cut from TASK-211's branch (same retrospective files). Suggestions only; no policy write path. Dispatch sonnet-implementer. PR after 211.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Built T001-T004 by a sonnet-implementer dispatch (pinned claude-sonnet-5-5, tier=sonnet); its transcript was lost in a worker restart, so the served model is not re-verified here. Merged 211's squash (ours trick) and main cleanly. Gate: 444/444 turbo tasks (store-postgres left to CI). Deviations in specs/184-retro-policy-hints/deviations.md.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adds the retrospective policy-hints miner (spec 184). Repeated Cedar denials for the same principal, action and resource kind (counting would_deny in log-only mode and naming the forbid that decided), and approvals granted unchanged again and again, become hints citing the decision audit rows. Each hint carries a Cedar snippet validated against the generated schema (validatePolicySnippet, exported from authz-cedar) with Copy on the review page. Accepting only marks the hint noted: no policy is written (asserted in tests); the operator edits policy themselves.
<!-- SECTION:FINAL_SUMMARY:END -->
