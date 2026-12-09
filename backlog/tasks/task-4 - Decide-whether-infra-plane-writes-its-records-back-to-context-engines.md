---
id: TASK-4
title: Decide whether infra-plane writes its records back to context engines
status: Done
assignee: []
created_date: '2026-12-09T03:48:00Z'
updated_date: '2026-12-09T05:09:00Z'
labels:
  - decision
  - knowledge
dependencies: []
ordinal: 4000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
infra-plane creates primary records (incident timelines, action history, plans and approvals). Decide whether summaries are also published to context engines such as Akashic through a write port, or stay in infra-plane only. Record as an ADR.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An ADR records the decision
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR-0011 accepted. infra-plane does not publish copies of its records to context engines. Each record type has one owning store (routing table), reached through a record-store port; a built-in PostgreSQL adapter owns types no engine can hold yet; types hand over between stores via export, import, verify, switch, delete, with no dual writes; URN record ids survive handover. Lessons and decisions are born in the knowledge engine after approval; runbook changes go to git as PRs.
<!-- SECTION:FINAL_SUMMARY:END -->
