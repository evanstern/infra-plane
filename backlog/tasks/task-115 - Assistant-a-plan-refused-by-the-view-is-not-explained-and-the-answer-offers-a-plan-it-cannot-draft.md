---
id: TASK-115
title: >-
  Assistant: a plan refused by the view is not explained, and the answer offers
  a plan it cannot draft
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T03:45:00Z'
updated_date: '2026-12-12T20:40:04Z'
labels:
  - bug
  - assistant
dependencies: []
priority: medium
ordinal: 111000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in live test 3 of assistant tool calling in production. The operator asked the Inbox assistant for a VM snapshot. The Inbox profile allows backup plans only (spec 042), so plan_change was refused with reason not allowed on this view. That refusal is correct, and nothing changed on the hypervisor. Three defects follow from it. First, the answer did not say that the request was refused, or why. It said that a snapshot goes through a plan. Second, the answer ended with an offer to draft the plan, which this view cannot do. It did not name the VM page, where the plan can be proposed. Third, the stored answer lists the get_vm step only. The refused plan_change call, made in a later tool round, is in the audit log but not in the toolCalls of the answer record. The operator could not tell whether a plan existed.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When plan_change is refused as not allowed on this view, the answer states the refusal and names the page where that plan can be proposed
- [ ] #2 The answer does not offer to draft a plan that the view cannot propose
- [ ] #3 The refused call is stored on the answer record and shows as a refused step
- [ ] #4 A test reproduces the live case: a snapshot request on the Inbox profile, with the refusal in a later tool round
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 092: reproduce the missing later-round refused step (incl. reused provider call ids) and fix it; refusal content names the pages (by assist profile) that allow the plan kind; answer prompt gets this turn's refused steps and a rule to state the refusal and not offer plans the view cannot propose. One sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-12, live test 4: on the VM page a plan_change refused for a duplicate snapshot name was stated plainly in the answer and stored as a refused step. The three defects above are therefore specific to the view refusal, or to a refusal in a later tool round.
<!-- SECTION:NOTES:END -->
