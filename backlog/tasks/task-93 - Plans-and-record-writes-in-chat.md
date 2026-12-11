---
id: TASK-93
title: Plans and record writes in chat
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:24Z'
updated_date: '2026-12-11T22:19:26Z'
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
- [x] #1 The model can call plan_change and cannot call apply_change in chat
- [x] #2 Approval of a chat-proposed plan is recorded on the plan with who and when
- [x] #3 A record write runs only after the operator confirms the listed records, and is audited with its reason
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 040. Two sonnet dispatches: phase 1 (core and contracts), phase 2 (API, UI, web, screens). Orchestrator reviews after each and compares screens with docs/design/product/confirmed/.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Shows as the Confirmation (compact, inline, no card frame: it must not look like a plan) and the plan block. Operator, decision 6: a non-destructive plan is approvable in the block once its raw change has been opened; a destructive plan only on the plan page (docs/design/product/SPEC.md sections 8.2, 11.8, 11.11). Carries the Confirmation and the plan block (docs/design/design-system/additions-proposal.md sections 4.11, 4.12). Possible missing dependency, not added: the raw change section of the plan card (the I7 half of TASK-86) must exist before in-chat approval ships; build on it or build it here.

2026-12-11: claimed under the wave 1 runbook, lane B, after TASK-92 merged (PR #46). OC-5 Q10 answered by the operator on a decision card: 'Yes, as the spec proposes' (further plans in a turn fold to rows; a destructive plan renders compact). Builds the raw change section of the plan card here (the I7 half of TASK-86). No real record operation ships here; TASK-98 registers snooze and dismiss on this machinery.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 1 (T001-T006, commits 008963e..2f8ada2): plan_change in chat.base with apply_change and any other change op refused by id and effect (audited); plan display full/row/compact read back from the gate; raw change view from what the plan holds (command/diff fields exist but stay unset: the port has no such text); approval via chat|plan-page, and the gate refuses via chat on a destructive plan; record machinery (preview, one pending confirmation per turn, 15-minute expiry, compare-and-set confirm, cancel, undo through a declared inverse) proven with test-only operations; plan prompt rule only on turns that propose. AC 1-3 covered in core tests. Left for phase 2: apply's result back to the model on the next turn (spec decision 6). served= from the implementer's report.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 2 (T006b-T011, commits 47003a8..c6e9cbb): later turns re-read the conversation's plans as live chunks (apply's result reaches the model); confirm/cancel/undo endpoints (session + CSRF as plan approve); plan detail carries rawChange; PlanBlock with the raw-change guard, PlanRow, PlanBlockCompact (amber only through PlanCard's PlanBand, token gate unchanged), Confirmation inline with no frame; plan page shows the raw change and 'approved in chat'; 20 screens. Orchestrator reviewed confirmation-pending-1280-light against SPEC 11.8 (bold question with 'asks first', record rows with pill and id, own-record line, reason + Confirm + Cancel, no border or fill). Note: the screen fixtures show a command line ('qm reboot') on the raw change; the product never sets command today (fixture-only, tests and screens). served= from the implementer's report.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

CI e2e on dc76e85 failed: quickstart.spec.ts:132 getByText(/^Step 2:/) matched both the steps list and the new raw change section (strict mode). Fix b178bbc: the steps list gets aria-label 'Steps' and the locator is scoped to it; the assertion is unchanged. served= from the implementer's report.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The chat can propose plans (plan_change) and never apply them: apply_change and any other change operation are refused by id and effect. Chat-proposed plans render as plan blocks read back from the gate: Approve only after the raw change section is opened, recorded on the plan with via chat, who and when; destructive plans compact with a link to the plan page; further plans as rows (operator Q10). Apply stays on the plan page, and the next turn re-reads the plan so the model sees the result. Record writes show one inline Confirmation listing every record, run only on Confirm with the reason audited, and can be undone through a declared inverse. The first real record operations arrive with TASK-98.
<!-- SECTION:FINAL_SUMMARY:END -->
