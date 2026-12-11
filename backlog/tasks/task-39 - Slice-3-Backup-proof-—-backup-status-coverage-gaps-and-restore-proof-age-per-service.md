---
id: TASK-39
title: >-
  Slice 3: Backup proof — backup status, coverage gaps and restore-proof age per
  service
status: In Progress
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T03:24:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies: []
priority: high
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sees, per service, when its backup last ran, whether it verified, its size trend, and how old its last proven restore is. Services with data but no backup are flagged.

**Scope (from the design research feature map):**
- Backup dashboard: last run, size trend, verify status, restore-proof age (H1).
- Backup-gap finder: named volumes and databases with no backup mechanism (H3).
- Restore proof is a recorded fact with a date, not a claim in prose.
- Q&A can cite backup state as live state (ADR-0007).

**Builds on:** the operator's slice order (TASK-5: inventory, then cited Q&A, then backup proof); the record store (ADR-0011); the write gate (ADR-0009) for any action; the context-source port.

**New ports or adapters:** a backup-status source port and a first adapter that reads backup job results; a restore-proof record type.

**Open questions for the spec:**
- How backup jobs report results: log files, an exit-status record, or the backup tool's API.
- The gap finder needs volume and database inventory. Bring the container-runtime adapter (TASK-45) into this slice, or ship this slice after TASK-45.
- Which write action, if any, this slice carries in full (ADR-0004), for example 'run a backup now'.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).

Spec: specs/030-backup-proof
<!-- SECTION:DESCRIPTION:END -->
