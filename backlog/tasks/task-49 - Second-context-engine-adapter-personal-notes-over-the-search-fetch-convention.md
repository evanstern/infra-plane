---
id: TASK-49
title: 'Second context engine adapter: personal notes over the search/fetch convention'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T04:48:15Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-2
dependencies: []
ordinal: 48000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Answers can draw on a second engine, opt-in per question or per deployment, proving the context-source port with more than one real engine.

**Scope (from the design research feature map):**
- Federated retrieval over more than one engine (A4).
- Pointer-index fallback behind the port if the engine's own search is weak (D7).

**Builds on:** the context-source port (ADR-0007, ADR-0015) and rank fusion in cited Q&A.

**New ports or adapters:** an adapter for an engine that serves the search/fetch MCP convention.

**Open questions for the spec:**
- Opt-in model for personal sources.
- Whether the engine's search is good enough or needs the fallback.
- A local index of copied content (feature map A5, A6) is ruled out by ADR-0007; only the per-adapter pointer index is allowed.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An MCP search/fetch server configured only by a file entry answers questions with cited, validated chunks
- [ ] #2 A personal source is searched only when switched on for the question, never by agents, schedules or evals; the answer records it
- [ ] #3 Settings > Sources lists the configured sources and their state
- [ ] #4 The demo set covers both the on and off cases and passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/071-second-context-engine. Phase 1 (T001-T004) generic source-mcp adapter, fake server, config file, personal opt-in in core; phase 2 (T005-T009) API, toggle and Settings > Sources, eval cases, docs, e2e. Built on recommended answers pending decision cards (Open Brain via generic MCP search/fetch adapter; personal sources per question, off by default).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: build this as a generic source-mcp adapter configured as data (MCP consumption level 1). (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): No new screen. Shows in the sources line of Ask and the assistant panel, and in Settings under sources (docs/design/product/SPEC.md sections 12, 14.5). No design-system additions.

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Phase 1 (T001-T004) done; check baseline only (store-postgres).

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Operator answers 2026-12-12 04:33Z (decision cards): Open Brain via the generic MCP search/fetch adapter; personal sources per deployment (configured = searched, people and agents alike). Phase 2 had built the recommended per-question toggle; phase 3 (T010-T011) removes it.
<!-- SECTION:NOTES:END -->
