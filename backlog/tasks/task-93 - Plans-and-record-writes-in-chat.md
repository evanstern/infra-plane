---
id: TASK-93
title: Plans and record writes in chat
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:24Z'
updated_date: '2026-12-11T21:49:06Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-91
  - TASK-92
references:
  - specs/040-plans-and-records-in-chat/spec.md
ordinal: 92000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The assistant can propose an external change as a plan and make own-record writes after one confirm.

**Scope.** plan_change callable from chat, rendered as the plan card with the approve guard; apply stays an operator click and its result returns to the model; the record effect class with a confirm that lists every record touched.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The model can call plan_change and cannot call apply_change in chat
- [ ] #2 Approval of a chat-proposed plan is recorded on the plan with who and when
- [ ] #3 A record write runs only after the operator confirms the listed records, and is audited with its reason
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 040. Two sonnet dispatches: phase 1 (core and contracts), phase 2 (API, UI, web, screens). Orchestrator reviews after each and compares screens with docs/design/product/confirmed/.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Shows as the Confirmation (compact, inline, no card frame: it must not look like a plan) and the plan block. Operator, decision 6: a non-destructive plan is approvable in the block once its raw change has been opened; a destructive plan only on the plan page (docs/design/product/SPEC.md sections 8.2, 11.8, 11.11). Carries the Confirmation and the plan block (docs/design/design-system/additions-proposal.md sections 4.11, 4.12). Possible missing dependency, not added: the raw change section of the plan card (the I7 half of TASK-86) must exist before in-chat approval ships; build on it or build it here.

2026-12-11: claimed under the wave 1 runbook, lane B, after TASK-92 merged (PR #46). OC-5 Q10 answered by the operator on a decision card: 'Yes, as the spec proposes' (further plans in a turn fold to rows; a destructive plan renders compact). Builds the raw change section of the plan card here (the I7 half of TASK-86). No real record operation ships here; TASK-98 registers snooze and dismiss on this machinery.
<!-- SECTION:NOTES:END -->
