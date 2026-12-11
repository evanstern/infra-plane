---
id: TASK-91
title: Chat tool loop over read capabilities
status: To Do
assignee: []
created_date: '2026-12-11T17:43:23Z'
updated_date: '2026-12-11T19:53:04Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-90
references:
  - docs/design/assistant/capabilities.md
ordinal: 90000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The chat can call read capabilities and cite their results.

**Scope.** LLM port gains an optional toolCalling feature; the OpenAI-compatible adapter maps it to function calling; the core runs the loop with a step limit and deadlines; each tool result becomes a live chunk with a handle; the stream carries tool parts; a model without tool calling keeps the retrieve-then-answer path.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A question that needs live state is answered from a tool call, with the result cited by handle
- [ ] #2 Levels 1 to 3 of citation validation run on tool-backed sentences
- [ ] #3 With toolCalling false, answers match today's behaviour
- [ ] #4 Every chat tool call is in the audit log with the operator as actor and the turn id
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Shows as the steps line and tool rows of a turn, citation cards that name the capability, target and age, and live sources in the sources line, in the panel and on Ask (docs/design/product/SPEC.md section 11.10). Carries the steps line (docs/design/design-system/additions-proposal.md section 4.10).
<!-- SECTION:NOTES:END -->
