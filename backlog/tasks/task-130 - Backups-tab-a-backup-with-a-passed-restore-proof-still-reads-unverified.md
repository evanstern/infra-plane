---
id: TASK-130
title: 'Backups tab: a backup with a passed restore proof still reads unverified'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T06:17:00Z'
updated_date: '2026-12-13T05:04:02Z'
labels:
  - web
  - bug
dependencies: []
priority: low
ordinal: 123000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in live test 9, the first real restore drill. The drill of a VM backup passed and wrote a restore proof. On the VM's Backups tab the Recent backups row of that same backup still shows the badge unverified in the Verification column, directly above the proof that says passed. The column shows the verification state that the backup source reports (packages/core/src/domain/backups.ts, Verification; packages/hypervisor-proxmox/src/backups.ts, verificationOf). A plain directory storage reports none, so every backup there reads unverified for ever. The operator reads the badge as the answer to: was this backup proven?
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A backup row shows that a restore proof exists for that backup, with its outcome
- [x] #2 The source's own verification state has a label that cannot be read as the restore result
- [x] #3 A source that never reports verification does not show a warning-style badge for that reason alone
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/102-backup-proof-label: Restore proof column per backup row; source verification renamed Source check with neutral not checked; report page and design page follow.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Auto mode refused the first implementer's git commit; Evan approved committing by decision card 2026-12-13 03:14Z (orchestrator committed T001-T002 as 29129e75).

Dispatch: tier=haiku pinned=haiku served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Recent backups on a VM's Backups tab gain a Restore proof column (newest proof matched by source and backup id; passed/failed pill with date linking to the proof row, else 'No proof'). The source's own verification column is now 'Source check' (checked / check failed / checking / not checked), with a description saying a restore proof is separate; 'not checked' is neutral, never warning. Report page and design page follow. e2e backup-proof-label passes; pnpm check 348/348.
<!-- SECTION:FINAL_SUMMARY:END -->
