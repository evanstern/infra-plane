---
id: TASK-56
title: >-
  Investigator agent: read-only investigation with every tool call shown,
  runbook-following
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:57Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-3
dependencies:
  - TASK-54
ordinal: 55000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** On an alert or on request, an agent investigates with read-only tools, shows its hypotheses and every tool call, loads the relevant runbook, and proposes write steps as plans.

**Scope (from the design research feature map):**
- Investigator agent (AG1).
- Runbook-following (AG2).
- Treat logs and docs as untrusted input (I6).

**Builds on:** the agent-runtime port (TASK-54), the MCP tools, cited Q&A sources, the write gate.

**Open questions for the spec:**
- Trigger sources: alerts only, or also on demand from chat.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: start after TASK-90; the investigator uses a read-only tool set from the registry. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the run page: hypotheses, every tool call as a tool row, the runbook loaded, the proposed plan. Started from the assistant it carries the mark 'starts a run' (operator: as drawn for now; class open, SPEC Q1) (docs/design/product/SPEC.md sections 10, 11.7). Uses the Run family from TASK-54 and the tool row from TASK-92 (docs/design/design-system/additions-proposal.md section 4.10).
<!-- SECTION:NOTES:END -->
