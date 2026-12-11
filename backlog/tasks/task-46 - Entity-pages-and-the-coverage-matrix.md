---
id: TASK-46
title: Entity pages and the coverage matrix
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:42:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-1
dependencies:
  - TASK-45
  - TASK-39
  - TASK-66
ordinal: 45000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Every service has a page: purpose, ADRs, runbooks, backup row, monitoring checks, secret names. A matrix shows every service against monitored, backed up, restore-tested, documented, image-pinned and log-capped.

**Scope (from the design research feature map):**
- Entity pages (B6).
- Coverage matrix (B7).
- 'Explain this thing' cited panel per entity (A7).

**Builds on:** inventory (TASK-45), backup proof (TASK-39), health (TASK-66), cited Q&A for the explainer panel.

**Open questions for the spec:**
- Where per-service metadata lives: the IaC repo, deployment config, or a context engine.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
