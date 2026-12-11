---
id: TASK-53
title: >-
  Knowledge capture: lessons, decisions and runbook changes from chat, as
  artifacts
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:56Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-2
dependencies: []
ordinal: 52000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A resolved conversation can become a lesson, a decision record or a runbook-change pull request, approved by the operator. Nothing is left only in chat.

**Scope (from the design research feature map):**
- Knowledge capture loop (A10).
- Abstention to research task: 'no source' opens a task (A11).

**Builds on:** the record-store port and routing table (ADR-0011): lessons and decisions are born in the knowledge engine after approval; runbook changes are git PRs.

**New ports or adapters:** a forge adapter for opening pull requests.

**Open questions for the spec:**
- Approval flow for knowledge writes (same gate as infra writes, or a lighter one).

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as a 'Capture' action on a conversation in Ask and the assistant panel; a lesson or decision is a record write that asks first; 'no source' offers 'open a research task' (docs/design/product/SPEC.md sections 11.8, 14.5). Uses the Confirmation from TASK-93 (docs/design/design-system/additions-proposal.md section 4.11).
<!-- SECTION:NOTES:END -->
