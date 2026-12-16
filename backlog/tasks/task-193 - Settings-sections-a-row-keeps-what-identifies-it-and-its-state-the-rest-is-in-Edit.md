---
id: TASK-193
title: >-
  Settings sections: a row keeps what identifies it and its state, the rest is
  in Edit
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T06:21:24Z'
updated_date: '2026-12-16T19:00:16Z'
labels:
  - declutter
dependencies:
  - TASK-192
ordinal: 171000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Inside a Settings section a row shows only what identifies the thing and its state in words; its other fields and Remove are in Edit (Q3). Drawn for Host access: a host is one line with a clear pass or fail per host, its address and four accounts are in Edit, and Test all is new. The same cut is specified per section at sweep time; internal breakdown is one subtask per section. The pass or fail mark of the host access test is carded separately on main; this card takes its result as given. The Audit and Secrets pages stay as built (Q4). Decision: docs/decisions/task-158-declutter-settings.md. Mock-up: docs/design/declutter/phase-6/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A host is one line with a pass or fail and Test and Edit; Test all runs every host
- [x] #2 Each section's rows are cut to identity and state, with the rest in Edit
- [x] #3 The Audit and Secrets pages are unchanged
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 164 (specs/164-settings-rows), built on TASK-192 (spec 163). Phases: host access (drawn); other sections one subtask each; e2e and docs. One sonnet-implementer dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
T001-T007 built. pnpm check: only store-postgres (Docker) fails; web 1355 tests pass. Add forms stay inline; Details (read-only dialog) where a row had no Edit. No screenshots: the app needs the compose stack.

CI e2e fix (key rows by row slot; PR repos read in Edit):
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Inside each Settings section a row is one line: what identifies it, its state in words, a mark only when something is wrong or was checked, and at most a check verb and Edit. Host access: one line per host with a clear pass or fail, address, accounts, Disable and Reset in Edit, and a new Test all that announces its tally. The other sections are cut the same way (Details where there was no Edit); Remove/Revoke/Reset only through Edit. Audit and Secrets unchanged. Spec 164.
<!-- SECTION:FINAL_SUMMARY:END -->
