---
id: TASK-103
title: Patch a VM through a gated plan
status: To Do
assignee: []
created_date: '2026-12-12T00:47:31Z'
labels:
  - roadmap
  - slice
dependencies:
  - TASK-42
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator patches a VM's pending updates (all, or security only) through a plan that shows the packages, is approved, and is applied through the write gate, with a reboot as a separate step when needed.

**Builds on:** TASK-42 host hygiene (host-facts port, SSH adapter, pending updates), ADR-0009 (gated writes), the plan flow.

**Operator decision (2026-12-11):** TASK-42 reports only; patching is this later card.

**Open questions for the spec:** whether the host-facts port grows a write operation or a separate host-actions port carries it; patch windows; what the sudo rule allows.
<!-- SECTION:DESCRIPTION:END -->
