---
id: TASK-44
title: Secret inventory and rotation tracking (names only, never values)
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
  - TASK-45
ordinal: 43000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sees which secrets each stack references, their age and last rotation, and the rotation runbook. No secret value ever reaches the UI or the LLM.

**Scope (from the design research feature map):**
- Secret inventory and rotation tracking (H11).
- Secret-reference coverage per stack (D6).

**Builds on:** the container inventory (TASK-45); ADR-0002 (no site data in the repo).

**New ports or adapters:** a secrets-manager adapter that reads metadata only.

**Open questions for the spec:**
- Which secrets managers to support first.
- Relation to the secrets broker (TASK-72).

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
