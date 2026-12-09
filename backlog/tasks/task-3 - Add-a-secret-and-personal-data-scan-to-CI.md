---
id: TASK-3
title: Add a secret and personal-data scan to CI
status: To Do
assignee: []
created_date: '2026-12-09T03:48:00Z'
labels:
  - security
  - ci
dependencies: []
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0002 forbids site-specific and personal data in the repo. Add a CI check (e.g. gitleaks plus a deny-list of site identifiers supplied from a CI secret, never committed) that fails a PR on a hit.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 CI fails a PR that adds a secret or a deny-listed identifier
- [ ] #2 The deny-list lives outside the repository
<!-- AC:END -->
