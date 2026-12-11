---
id: TASK-58
title: 'Weekly ops digest: what changed, failed, drifted, or is unverified'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:43:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-3
dependencies:
  - TASK-38
  - TASK-54
  - TASK-69
ordinal: 57000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A scheduled agent writes a weekly digest as an artifact, citing its sources.

**Scope (from the design research feature map):**
- Weekly ops digest (F4).
- Scheduled health, drift and backup-proof reviews (AG5).

**Builds on:** the scheduler (TASK-38), the agent-runtime port (TASK-54), the timeline (TASK-69), cited Q&A.

**Open questions for the spec:**
- Where the digest is delivered and stored (record type 'agent report', ADR-0011).

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
