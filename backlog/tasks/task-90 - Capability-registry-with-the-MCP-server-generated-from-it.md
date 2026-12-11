---
id: TASK-90
title: Capability registry, with the MCP server generated from it
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:22Z'
updated_date: '2026-12-11T20:46:28Z'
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
- [x] #1 The 18 existing MCP tools are served from registry definitions with unchanged names, schemas and audit entries
- [x] #2 A capability whose required port feature is missing is absent from every tool set
- [x] #3 The boundary check still passes: the core imports no MCP or AI SDK package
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

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 3-4 (T008-T011, commits a671f57..641c9b5): tool sets as data (agent.default = all 19), resolveToolSet drops operations whose requires is unmet; get_task_log requires hypervisor.taskLog (the only tool gated on a port flag; backup tools read BackupService, which an archive-only deployment feeds, so they are not gated on a hypervisor flag). Agent keys carry an optional toolSet id (no migration: postgres stores record bodies as JSON); an unknown id gives no tools and one console.warn per request. Server test proves a tool with an unmet requirement is absent from tools/list and uncallable. Golden unchanged. Local pnpm check 90/91 (store-postgres needs Docker). served= from the implementer's report.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The 19 MCP tools are now Operations in packages/core/src/app/operations, with the audit wrapper (invokeOperation) in the core; apps/mcp registers tools by walking a resolved tool set. A golden tools/list file and per-tool audit tests, written first on the old code, pass unchanged. Tool sets are data, an operation whose port feature is off is absent from every set, and an agent key can carry a tool-set id. Next: TASK-91 uses the same registry and invokeOperation for the chat tool loop.
<!-- SECTION:FINAL_SUMMARY:END -->
