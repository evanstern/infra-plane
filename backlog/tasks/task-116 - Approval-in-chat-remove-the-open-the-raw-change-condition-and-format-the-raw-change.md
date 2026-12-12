---
id: TASK-116
title: >-
  Approval in chat: remove the open-the-raw-change condition and format the raw
  change
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T04:37:00Z'
updated_date: '2026-12-12T21:16:36Z'
labels:
  - decision
  - web
dependencies: []
priority: medium
ordinal: 112000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator feedback 2026-12-12, during live test 3, on approving a non-destructive snapshot plan in the chat plan block. ADR-0022 decision 8 and spec 040 disable Approve until the raw change section has been opened. The operator no longer wants this condition, for two reasons. First, the collapsed section already shows the first lines of the raw change, so for a small plan the whole change is visible before it is opened, and the condition adds nothing. Second, it puts one more step between the request and the result. The operator wants to trust that the plan card states what was asked, and to open the raw change only as a check. The operator also asks that the raw change be formatted for reading. Today the parameters are printed with JSON.stringify (packages/ui/src/components/ds/plan-card.tsx). This changes an accepted decision, so it needs a new ADR that supersedes ADR-0022 decision 8. The operator said nothing about destructive plans. Until the ADR says otherwise, those stay on the plan page with the acknowledgement step.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A new ADR supersedes ADR-0022 decision 8 and records the operator's two reasons
- [x] #2 Approve on a non-destructive plan block is enabled without opening the raw change
- [x] #3 The raw change stays available in the plan block and on the plan page, closed by default
- [x] #4 The raw change shows parameters as formatted, labelled values, not as one line of JSON
- [x] #5 The ADR states the rule for destructive plans
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 093, ADR-0080 supersedes ADR-0022 decision 8 (operator's own request on the card). Approve in the chat plan block without opening the raw change; destructive plans unchanged (plan page + acknowledgement); raw change params as labelled, formatted values. One sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 093, ADR-0080 (supersedes ADR-0022 decision 8; ADR-0022 status line notes it per the ADR README). Approve in the chat plan block no longer waits on opening the raw change; destructive plans unchanged (plan page with acknowledgement, compact in chat). Raw change params render as labelled values (RawParams definition list; preview lines key: value). Gallery, unit tests and e2e updated; local e2e 223 passed.
<!-- SECTION:FINAL_SUMMARY:END -->
