---
id: TASK-56
title: >-
  Investigator agent: read-only investigation with every tool call shown,
  runbook-following
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T00:43:29Z'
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Investigate on an alert inbox item starts an investigation run on an investigator runtime, showing hypotheses and every tool call
- [ ] #2 The investigator key can propose plans and report hypotheses on its own run, and nothing else writes
- [ ] #3 A matching runbook is found, loaded and shown on the run page
- [ ] #4 Logs and documents reach the agent in an untrusted envelope, proven on every listed tool
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/053-investigator. Phase 1 core, MCP, API; phase 2 web, chat start, e2e, screens. Trigger question asked by decision card 2026-12-12; draft follows the recommended answer (inbox items and the assistant).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: start after TASK-90; the investigator uses a read-only tool set from the registry. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the run page: hypotheses, every tool call as a tool row, the runbook loaded, the proposed plan. Started from the assistant it carries the mark 'starts a run' (operator: as drawn for now; class open, SPEC Q1) (docs/design/product/SPEC.md sections 10, 11.7). Uses the Run family from TASK-54 and the tool row from TASK-92 (docs/design/design-system/additions-proposal.md section 4.10).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 (T001-T006) done: 4640425..baa904b. Full check 134/135 (store-postgres needs Docker). agent.investigator set (24 tools, own golden; default golden unchanged); runtime role; runs kind and subject; report_hypothesis, find_runbook, get_document; untrusted envelope on logs and documents; start_investigation is effect record with mark run (Q1 open), operator-only; POST /api/agents/investigations; demo-investigator runtime. Runbook fetched is attributed to the caller runtime's only open investigation (get_document has no run id).
<!-- SECTION:NOTES:END -->
