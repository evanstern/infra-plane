---
id: TASK-3
title: Add a secret and personal-data scan to CI
status: Done
assignee: []
created_date: '2026-12-09T03:48:00Z'
updated_date: '2026-12-09T05:24:00Z'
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
- [x] #1 CI fails a PR that adds a secret or a deny-listed identifier
- [x] #2 The deny-list lives outside the repository
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
data-scan workflow: gitleaks v8.30.1 (pinned, checksum-verified, self-tested on a run-time secret, full-history scan with --redact) and scripts/check-denylist.sh (tracked files plus PR commit messages vs the DATA_SCAN_DENYLIST secret; prints locations only). The 7-case self-test proves the scan fails on a deny-listed match and never echoes it; both jobs pass on PR #5 with the secret set (11 patterns). The deny-list lives only in the repo secret and ~/.config/infra-plane/denylist.
<!-- SECTION:FINAL_SUMMARY:END -->
