---
id: TASK-109
title: Backup coverage from Proxmox scheduled backup jobs
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T02:53:13Z'
updated_date: '2026-12-12T21:31:53Z'
labels:
  - proxmox
  - roadmap
  - placeholder
dependencies: []
ordinal: 107000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Backup coverage shows which VMs a scheduled Proxmox backup job covers, not only which have a recent backup, so a VM left out of every job is flagged before its first missed backup.

**Why.** `GET /cluster/backup` lists the scheduled vzdump jobs (schedule, selection, storage, retention), and `GET /cluster/backup-info/not-backed-up` lists guests no job covers. infra-plane infers coverage from backup files and failed tasks today (TASK-39, `packages/hypervisor-proxmox/src/backups.ts`).

**Scope.**
- Read jobs and the not-backed-up list through the backup source, behind a capability flag; fake and contract suite gain it.
- Coverage matrix (TASK-46) shows the job, schedule and retention per VM, and flags uncovered VMs.

**Open questions for the spec:**
- Does this extend the backup-source port, or the hypervisor port's backups capability?

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Scheduled backup jobs (schedule, storage, retention, enabled) show per VM on the backups report and the VM Backups tab
- [x] #2 A VM backup subject no enabled job covers carries the unscheduled flag, counted in coverage and the backup Inbox item
- [x] #3 Proxmox and fake serve jobs through the backup-source port's jobs capability, with contract tests
- [x] #4 docs/backups.md explains schedules, the flag and the token rights
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/109-backup-jobs, ADR-0092 (operator pick: backup-source port, jobs capability): jobs + uncovered on the backup-source port, served by the hypervisor source via a hypervisor capability, Proxmox /cluster/backup + not-backed-up, flag unscheduled, schedule shown on backups report and VM Backups tab, fake, docs.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator pick 2026-12-12 20:51Z: backup-source port, jobs capability.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 109 / ADR-0092: backup-source port jobs capability (jobs + uncovered), served by backup-hypervisor through a hypervisor backupJobs capability; Proxmox /cluster/backup (all-minus-exclude, list, pool, node limit, retention) and not-backed-up; flag unscheduled (Not scheduled) in coverage and backup.behind; Schedule column and card; fake with one uncovered VM; docs/backups.md. Deviations D1-D3.
<!-- SECTION:FINAL_SUMMARY:END -->
