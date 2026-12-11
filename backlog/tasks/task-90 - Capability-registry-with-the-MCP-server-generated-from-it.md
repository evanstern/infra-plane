---
id: TASK-90
title: Capability registry, with the MCP server generated from it
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:22Z'
updated_date: '2026-12-11T20:43:37Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-89
references:
  - specs/037-capability-registry/spec.md
ordinal: 89000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Every existing tool is defined once in the core; apps/mcp registers tools by walking the registry. No behaviour change.

**Scope.** Registry and definition type in the core; schemas in packages/contracts; the audit wrapper moves from apps/mcp to the registry; tool sets as data; an agent key can carry a tool set.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The 18 existing MCP tools are served from registry definitions with unchanged names, schemas and audit entries
- [ ] #2 A capability whose required port feature is missing is absent from every tool set
- [ ] #3 The boundary check still passes: the core imports no MCP or AI SDK package
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 037. Two sonnet dispatches: phases 1-2 grouped (golden tests first, then the move; recorded call: the golden tests are what the move is judged by, so one implementer holds both), then phases 3-4. Orchestrator reviews after each.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Shows as the capability ids in the panel's 'Tools here' list and in every tool row, and as the tool set on each key on the Agent keys page (docs/design/product/SPEC.md sections 11.3, 11.10, 12). No design-system additions.

2026-12-11: claimed under the wave 1 runbook, lane B, after TASK-89 (ADR-0022..0025 accepted, PR #40 merged). The MCP server has 19 tools (whoami plus 18 domain tools); the card's '18' counts the domain tools.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 1-2 (T001-T007, commits abb45b5, 7939963): golden tools/list (19 tools) and per-tool call and audit tests written and green on the old code, then every tool moved into packages/core/src/app/operations and apps/mcp walks the registry. Orchestrator verified the golden file is unchanged between the two commits and the test file was not edited. Calls: ask_question effect read (stores its answer as a side effect; revisit with TASK-91), ids stay snake_case. Local pnpm check 90/91 (store-postgres needs Docker). served= from the implementer's report.
<!-- SECTION:NOTES:END -->
