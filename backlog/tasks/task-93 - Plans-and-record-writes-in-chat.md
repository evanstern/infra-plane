---
id: TASK-93
title: Plans and record writes in chat
status: To Do
assignee: []
created_date: '2026-12-11T17:43:24Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-91
  - TASK-92
references:
  - docs/design/assistant/capabilities.md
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
