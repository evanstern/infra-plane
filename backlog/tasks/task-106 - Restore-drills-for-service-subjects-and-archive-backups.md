---
id: TASK-106
title: Restore drills for service subjects and archive backups
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T01:31:24Z'
updated_date: '2026-12-12T10:20:04Z'
labels:
  - roadmap
  - slice
dependencies:
  - TASK-40
ordinal: 104000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Drills cover service subjects and file-level archive backups, not only hypervisor VM backups, through a second DrillTargetPort adapter.

**Builds on:** TASK-40 (spec 049, ADR-0040).

**Open questions for the spec:** which archive tool first; where the throwaway target runs; how a service subject maps to its archive.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Service subjects with archive backups can be drilled: the newest verified archive is copied to a scratch folder on a configured drill host, hash-checked, unpacked and checked with file and command checks, then removed
- [ ] #2 Unpacking refuses absolute or .. entries; tear-down only removes marked folders under the configured base
- [ ] #3 The drill host account is configurable in the hosts file and in Settings host access
- [ ] #4 The service Backups view, Inbox action, leftover item and propose job cover service drills
- [ ] #5 Docs give the drill host setup, every key, a copy-paste example and how to verify
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 082 (specs/082-archive-drills; lane A's 063-067 block is used up). Operator answers 2026-12-12 10:18Z: archive folder first; scratch folder on a drill host over SSH. ADR-0047. Phase 1 back end, phase 2 web/e2e, each dispatched to sonnet.
<!-- SECTION:PLAN:END -->
