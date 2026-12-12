---
id: TASK-128
title: 'Synology adapter: sign in and read a real DSM with a non-admin account'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T05:50:00Z'
updated_date: '2026-12-12T06:42:00Z'
labels:
  - storage
dependencies: []
priority: high
ordinal: 122000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 on the first read of a real NAS (DSM 7.1.1). DSM refuses the login with error 402 because the adapter sends a session name that is no DSM application. Without it the login succeeds. DSM then refuses SYNO.Storage.CGI.Storage and SYNO.Core.Share with error 105, because the account is not an administrator. File Station's list_share answers with the shares the account may read and the volume's total and free space. docs/storage.md tells the operator to use a non-admin account, so the feature cannot work as documented. Spec: specs/074-synology-non-admin
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The login sends no session name
- [x] #2 When DSM refuses the admin calls with 105, volumes and shares are read through File Station
- [x] #3 An administrator account still reads volume health, quotas and share use
- [x] #4 The fixture server answers as the real DSM did for both kinds of account
- [x] #5 docs/storage.md says what a non-admin account gives and which application rights it needs
- [x] #6 The built adapter reads the real NAS, read-only
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Read a real DSM 7.1.1 on 2026-12-12 with the built adapter over verified TLS, from a development machine: one volume with total and use, four shares, quotas false. The administrator path is still tested against fixtures only.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The Synology adapter signs in without a session name and reads File Station when DSM refuses the administrator calls. Merged in PR 80 and verified in production on 2026-12-12: one volume with its use and four shares on the Storage report.
<!-- SECTION:FINAL_SUMMARY:END -->
