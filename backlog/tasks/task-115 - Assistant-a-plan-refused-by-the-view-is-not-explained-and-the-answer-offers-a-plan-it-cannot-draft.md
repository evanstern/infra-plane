---
id: TASK-115
title: >-
  Assistant: a plan refused by the view is not explained, and the answer offers
  a plan it cannot draft
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T03:45:00Z'
updated_date: '2026-12-12T20:49:20Z'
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
- [x] #1 When plan_change is refused as not allowed on this view, the answer states the refusal and names the page where that plan can be proposed
- [x] #2 The answer does not offer to draft a plan that the view cannot propose
- [x] #3 The refused call is stored on the answer record and shows as a refused step
- [x] #4 A test reproduces the live case: a snapshot request on the Inbox profile, with the refusal in a later tool round
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 092: reproduce the missing later-round refused step (incl. reused provider call ids) and fix it; refusal content names the pages (by assist profile) that allow the plan kind; answer prompt gets this turn's refused steps and a rule to state the refusal and not offer plans the view cannot propose. One sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-12, live test 4: on the VM page a plan_change refused for a duplicate snapshot name was stated plainly in the answer and stored as a refused step. The three defects above are therefore specific to the view refusal, or to a refusal in a later tool round.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Root cause (spec 092 T001): with distinct call ids the record already kept the refused later-round plan_change. The step collapses only when the provider reuses a call id across rounds (call_0 in both rounds): callId keyed the web step list, stored results, handle item ids and display ids. Fix: a repeated provider id gets a unique step id (call_0~2); rounds sent back to the model keep the provider id. Not verified against the live gateway; it is the only mechanism that reproduces.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 092. Unique step ids when the provider reuses call ids, so a later-round refused step is stored and shown. A view refusal's tool result names the pages (from assist profiles) that can propose the plan kind and tells the model not to offer it here. Profile turns get answer rule 10 (state the refusal, name the page, never offer a plan kind the view lacks; lists the view's kinds) and an uncited 'Refused this turn:' list. Tests: qa-view-refusal.test.ts reproduces the Inbox two-round case.
<!-- SECTION:FINAL_SUMMARY:END -->
