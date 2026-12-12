---
id: TASK-77
title: 'Executable runbooks: runbook steps as runnable cells with recorded outputs'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T15:18:35Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-3
dependencies:
  - TASK-54
ordinal: 76000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A runbook runs step by step in infra-plane. Each step's output is recorded, and the run is an audit artifact.

**Scope (from the design research feature map):**
- Executable runbooks (AG3).

**Builds on:** the write gate (write steps become plans), the audit log, the agent-runtime port (TASK-54).

**Open questions for the spec:**
- Runbook format: plain Markdown with fenced cells, or a structured format.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Agents page under Runbooks and as a runbook page; an entity's Docs tab links a runbook with a Run action (docs/design/product/SPEC.md sections 7.2, 10, 14.4). Uses the steps pattern and tool row from TASK-92.

Claimed by lane D. Spec 118 (specs/118-executable-runbooks), ADR-0074. Open questions (format; what a cell may run) put to Evan by decision cards 2026-12-12; building on the recommendations: Markdown with fenced infra-plane cells; infra-plane tools only (writes become plans).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
