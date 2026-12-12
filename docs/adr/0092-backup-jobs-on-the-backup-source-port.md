---

number: 0092
title: Scheduled backup jobs are an optional capability of the backup-source port
date: 2026-12-12
status: Accepted
tags: [architecture, backups, ports]
---

# ADR-0092: Scheduled backup jobs are an optional capability of the backup-source port

## Context

Backup coverage comes from what the sources report as done (spec 030). A hypervisor also knows
what is scheduled and which guests no job covers (TASK-109). Evan picked, on 2026-12-12, the
backup-source port over the hypervisor port's backups capability, so any backup tool can report
its schedules.

## Decision

1. The backup-source port gains an optional `jobs` capability: the jobs (schedule, storage,
   retention, enabled, resolved subjects) and the subjects no job covers.
2. The generic hypervisor backup source serves it through an optional hypervisor capability, so the
   app reads jobs only through the backup-source port.
3. A VM subject that no enabled job covers is flagged `unscheduled`; sources without the capability
   add no flag.

## Consequences

- A VM left out of every job is flagged before its first missed backup.
- An archive tool adapter can later report its schedules the same way.
- Job writes stay out; they would be a gated plan on a later card.
