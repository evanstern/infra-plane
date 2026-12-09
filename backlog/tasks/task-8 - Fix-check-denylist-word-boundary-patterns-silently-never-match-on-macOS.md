---
id: TASK-8
title: 'Fix check-denylist: word-boundary patterns silently never match on macOS'
status: In Progress
assignee: []
created_date: '2026-12-09T05:50:00Z'
updated_date: '2026-12-09T16:13:00Z'
labels:
  - ci
  - bug
dependencies: []
ordinal: 8000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-09 while planning TASK-7. scripts/check-denylist.sh runs git grep -E. On macOS, git grep's ERE does not honour \b, so patterns such as \bjace\b match nothing. The script also discards git grep's stderr and treats every non-zero exit as no match, so a pattern that cannot be evaluated passes silently. The Linux CI runner honours \b, so local and CI results differ: a branch can scan clean locally and fail in CI. Fix: use one regex dialect on every platform (git grep -P, PCRE), fail on a grep error (exit status above 1), and add self-test cases for \b and for an invalid pattern.

Spec: specs/003-denylist-pcre
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 check-denylist.sh gives the same result on macOS and Linux for word-boundary patterns
- [ ] #2 An invalid pattern fails the scan instead of passing
- [ ] #3 The self-test covers both cases
<!-- AC:END -->
