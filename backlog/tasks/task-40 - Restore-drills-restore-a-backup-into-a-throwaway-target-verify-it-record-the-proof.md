---
id: TASK-40
title: >-
  Restore drills: restore a backup into a throwaway target, verify it, record
  the proof
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:42:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-39
  - TASK-38
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Restores are rehearsed on a schedule. Each drill restores into a disposable VM or container, checks the result, and records a dated restore proof that the backup dashboard shows.

**Scope (from the design research feature map):**
- Automated restore drills on a schedule (H2).
- Restore-drill agent that writes the proof (AG6).

**Builds on:** Backup proof (TASK-39), the scheduler (TASK-38), the hypervisor port for throwaway targets, the write gate.

**New ports or adapters:** possibly the agent-runtime port (TASK-54) if an agent runs the drill.

**Open questions for the spec:**
- What counts as verified per data kind: file checksums, a database query, an app health check.
- Approval model for drills: approve each run, or approve a standing schedule once.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
