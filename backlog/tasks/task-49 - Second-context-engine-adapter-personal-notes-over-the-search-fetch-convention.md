---
id: TASK-49
title: 'Second context engine adapter: personal notes over the search/fetch convention'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:55Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: build this as a generic source-mcp adapter configured as data (MCP consumption level 1). (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): No new screen. Shows in the sources line of Ask and the assistant panel, and in Settings under sources (docs/design/product/SPEC.md sections 12, 14.5). No design-system additions.
<!-- SECTION:NOTES:END -->
