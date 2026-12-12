---
id: TASK-106
title: Restore drills for service subjects and archive backups
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T01:31:24Z'
updated_date: '2026-12-12T12:10:01Z'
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
- [x] #1 Service subjects with archive backups can be drilled: the newest verified archive is copied to a scratch folder on a configured drill host, hash-checked, unpacked and checked with file and command checks, then removed
- [x] #2 Unpacking refuses absolute or .. entries; tear-down only removes marked folders under the configured base
- [x] #3 The drill host account is configurable in the hosts file and in Settings host access
- [x] #4 The service Backups view, Inbox action, leftover item and propose job cover service drills
- [x] #5 Docs give the drill host setup, every key, a copy-paste example and how to verify
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 082 (specs/082-archive-drills; lane A's 063-067 block is used up). Operator answers 2026-12-12 10:18Z: archive folder first; scratch folder on a drill host over SSH. ADR-0047. Phase 1 back end, phase 2 web/e2e, each dispatched to sonnet.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 judgment calls: new unpack check kind runs first (content problems fail the proof; space, unreachable or copy failures throw, no proof); service drills are drill.run with params.subject and no vmid; fingerprint pins archive size and sha256; scratch folder drill-<plan uuid>; new core port DrillArchiveStore over the archive folder; host-ssh stdin accepts an async iterable (streamed copy); drill.cleanup takes pool archive.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 2 judgment calls: demo drill moved to service:db (the wiki archive fails verification on purpose for the backups walk); Drills section also on the backups report page for subjects that are not catalog services; drillsResponseOf returns configured:false for a subject kind with no adapter; Settings drill account key by env var only (contract has only env refs).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Service and archive restore drills (spec 082, ADR-0047): drills now cover service subjects whose backups are files in the archive folder infra-plane already reads. The drill-archive-ssh adapter copies the newest verified archive to a marked scratch folder on a configured drill host over SSH (the new drill account in host access, editable in Settings), checks its SHA-256 on arrival, checks free space first, and unpacks it with format drivers (tar, tar.gz, tar.zst, tar.xz, zip) that refuse absolute and .. entries. File and command checks run inside the unpacked root; nothing is started. Tear-down only removes marked folders directly under the base. Adapters are chosen per source kind (IP_DRILL for VMs, IP_DRILL_ARCHIVE for archives), with a fake for the demo. The service Backups view, Inbox action, leftover item and propose job cover service drills. Check 324/324, e2e 206/206.
<!-- SECTION:FINAL_SUMMARY:END -->
