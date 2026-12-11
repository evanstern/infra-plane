---
id: TASK-91
title: Chat tool loop over read capabilities
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:23Z'
updated_date: '2026-12-11T21:11:09Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-90
references:
  - specs/038-chat-tool-loop/spec.md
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 038. Three sonnet dispatches: phases 1-2 grouped (port, audit, contracts, core loop; recorded call: the loop's tests need the foundations in the same hands), phase 3 (openai adapter), phase 4 (stream and UI, screenshots). Orchestrator reviews after each and compares screens with docs/design/product/confirmed/.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Shows as the steps line and tool rows of a turn, citation cards that name the capability, target and age, and live sources in the sources line, in the panel and on Ask (docs/design/product/SPEC.md section 11.10). Carries the steps line (docs/design/design-system/additions-proposal.md section 4.10).

2026-12-11: claimed under the wave 1 runbook, lane B, after TASK-90 merged (PR #43). Design call recorded in the spec: a tool phase before today's answer phase, so levels 1-3 and the no-tool path stay unchanged; tool calling is opt-in per deployment (LLM_TOOL_CALLING, default false).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 1-2 (T001-T008, commits 8a8b64c..89d942c): port toolCalling and completeWithTools, scripted fake, audit via/conversationId/turnId (hashed when present), data-tool contract, chat.base (nine reads) with evidence, app/qa-tools.ts tool phase, qa.ts integration, MCP ask_question. AC 1-4 proven in packages/core/test/qa-tool-turn.test.ts. Calls: toolCalling optional (absent = false); redactSecrets also runs on chunks; one deadline budget for tool and answer phases; extra answer-prompt rule only when tool chunks are present. served= from the implementer's report. Local pnpm check 90/91 (store-postgres needs Docker).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 3 (T009, commits d036949, 926cf22): llm-openai function calling behind option toolCalling (capabilities unchanged when off); IP_LLM_TOOL_CALLING (default false, IP_ prefix like every setting) documented in docs/deploy.md, deploy/.env.example and compose; buildQaService wires the chat.base tool phase. Server test proves a cited live:get_vm answer through /api/qa/turns with via-assistant audit entries. served= from the implementer's report.
<!-- SECTION:NOTES:END -->
