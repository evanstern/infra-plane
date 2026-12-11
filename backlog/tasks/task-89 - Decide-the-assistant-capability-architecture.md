---
id: TASK-89
title: Decide the assistant capability architecture
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:21Z'
updated_date: '2026-12-11T20:28:01Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies: []
references:
  - docs/design/assistant/capabilities.md
ordinal: 88000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator ratifies, amends or rejects the assistant architecture, recorded as ADRs.

**Scope.** Four decisions: one capability registry with effect classes (read, ui, record, change); a core-owned chat tool loop with tool calling as an optional LLM feature; display blocks filled from tool results by reference; assist profiles per view. The five open decisions in the design note are settled here.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each of the four decisions is an ADR, accepted or rejected by the operator
- [ ] #2 The five open decisions in the design note each have a recorded answer
- [ ] #3 Cards that depend on a rejected decision are updated or closed
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 036 (assistant-architecture-adrs). One sonnet dispatch writes ADR-0022 to ADR-0025 as Proposed, from docs/design/assistant/capabilities.md, the operator's answers in docs/decisions/task-96-product-ia.md and SPEC.md section 11. Orchestrator reviews, opens the PR, and puts the four ADRs to the operator (OC-3). After the verdicts: set each ADR's status, record the five answers and Q1/Q2/Q11, update dependent cards if any ADR is rejected, then merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator's answers 2026-12-11 (given in the product design thread, recorded in docs/decisions/task-96-product-ia.md; to be turned into ADRs here): (1) own-record writes: one confirm in chat; (2) profiles prioritise reads and restrict writes to the view; (3) NAS adapter in-process, read-only, behind a Storage port, and the port must allow several adapters and instances; (4) diagrams are structured graphs; (5) pass-through MCP tools after the auth gateway (TASK-73), and the plan must carry it so it is not forgotten. Also: approval in chat is accepted for non-destructive plans once the raw change is opened, destructive plans only on the plan page; starting an agent run keeps its own 'starts a run' mark for now, to be evaluated live.

Product design (TASK-96): No screen. Section 11 of docs/design/product/SPEC.md is written on the capabilities proposal and tags each rule that waits on this card. Two things for the ADRs that the design rounds found: starting an agent run has no effect class (SPEC Q1), and the rule that a suggestion carries the mark of its turn's strongest effect is proposed in section 11.7 and is not in the proposal.

2026-12-11: claimed under the wave 1 product build sweep runbook (lane B). Spec number 036.
<!-- SECTION:NOTES:END -->
