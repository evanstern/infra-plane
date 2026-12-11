---
id: TASK-92
title: 'Display blocks, phase 1: table, entity, log, plan, steps'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:24Z'
updated_date: '2026-12-11T21:29:52Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-91
references:
  - specs/039-display-blocks-phase-1/spec.md
ordinal: 91000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Tool results render in chat as typed displays, with data taken from the result by reference.

**Scope.** Display schemas in packages/contracts; one data-display stream part; a display registry and components in packages/ui; text fallbacks for MCP and unknown kinds; the show tool; Tool, Task and Chain of Thought patterns copied from AI Elements.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The five display kinds render from tool results in the Ask page
- [ ] #2 A display payload cannot carry values that are not in the referenced tool result
- [ ] #3 An unknown display kind renders its text fallback
- [ ] #4 New components pass the token and contrast checks
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 039. Two sonnet dispatches: phase 1 (contracts and core), phase 2 (API, UI, web, screens). Orchestrator reviews after each and compares screens with docs/design/product/confirmed/.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Shows as the table, entity, log and steps blocks, each with a caption, citation, cap line and 'Open full size', in one column (docs/design/product/SPEC.md section 11.11). Carries the block frame and the tool row (docs/design/design-system/additions-proposal.md sections 4.10, 4.12).

2026-12-11: claimed under the wave 1 runbook, lane B, after TASK-91 merged (PR #45). Design calls in the spec: the model requests a block with a data-free show operation; the server projects the payload from the step's stored redacted result; raw results never reach the browser except as a redacted, capped 'Raw result' in the steps block.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 1 (T001-T004, commits b3c1f67..bd84f66): display payload schemas and data-display part; stored redacted results (server-only, 256 KB cap) and a 16 KB redacted rawResult on the answer view; projectors for the nine chat reads (table/entity/log, openFullSize only to existing routes); strict data-free show (chat.base only; MCP golden unchanged); AC #2 property test in packages/core/test/display-projectors.test.ts. Calls: handles predicted in the tool phase so the model can name them; blocks emitted after an answered turn only; invalid show input is a failed step without an audit entry (invokeOperation semantics). served= from the implementer's report.
<!-- SECTION:NOTES:END -->
