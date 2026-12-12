---
id: TASK-53
title: >-
  Knowledge capture: lessons, decisions and runbook changes from chat, as
  artifacts
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T06:11:59Z'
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A lesson and a decision captured from a conversation land in the knowledge store after one confirmation, with Undo, and are audited
- [x] #2 A runbook change opens a draft pull request through the forge port after a diff confirmation; the conversation links to it
- [x] #3 An abstained answer can open a research item in the inbox
- [x] #4 ADR-0051 is Accepted; the GitHub change adapter passes its contract tests
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/072-knowledge-capture. Phase 1 (T001-T005) knowledge-store and forge-change ports, Akashic and GitHub adapters, operations, ADR-0051; phase 2 (T006-T010) wiring, Capture UI, research inbox kind, docs, e2e. Built on recommended answers pending decision cards (confirm card with Undo; research items in the inbox).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as a 'Capture' action on a conversation in Ask and the assistant panel; a lesson or decision is a record write that asks first; 'no source' offers 'open a research task' (docs/design/product/SPEC.md sections 11.8, 14.5). Uses the Confirmation from TASK-93 (docs/design/design-system/additions-proposal.md section 4.11).

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Operator answers 2026-12-12 05:03Z (decision cards): confirm card with Undo; research items in the inbox. Phase 1 (T001-T005) done; check baseline only.

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Phase 2 (T006-T010) done; second dispatch merged TASK-49 and regenerated a hand-edited pnpm-lock.yaml with pnpm install. Check 247/248 (store-postgres baseline).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Knowledge capture (spec 072, ADR-0051 amends ADR-0011 §8 for knowledge writes). Capture on a conversation drafts a lesson, decision or runbook change; lessons and decisions go to the knowledge store (KnowledgeStorePort; Akashic and fake adapters) after one confirmation showing the exact entry, with 15-minute Undo; runbook changes open a draft pull request through ForgeChangePort (GitHub and fake) after a diff confirmation. Abstained answers can open a research.open inbox item. IP_KNOWLEDGE_STORE, IP_CHANGE_REPOS; docs/knowledge-capture.md; e2e and screens.
<!-- SECTION:FINAL_SUMMARY:END -->
