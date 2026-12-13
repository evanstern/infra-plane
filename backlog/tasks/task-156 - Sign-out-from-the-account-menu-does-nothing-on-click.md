---
id: TASK-156
title: Sign out from the account menu does nothing on click
status: Done
assignee:
  - '@claude'
created_date: '2026-12-13T18:49:57Z'
updated_date: '2026-12-13T19:02:11Z'
labels:
  - web
  - bug
dependencies: []
priority: high
ordinal: 144000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Clicking Sign out in the shell's account menu closes the Radix dropdown, which unmounts the sign-out form before the browser submits it (Chromium: 'Form submission canceled because the form is not connected'). No sign-out has ever reached the server in production. Enter on the item works. Found by Evan 2026-12-13 after the Cedar deploy; unrelated to permissions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Clicking Sign out in the account menu posts /auth/sign-out and ends the session
- [x] #2 An e2e test clicks Sign out and lands signed out
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Sign out DropdownMenuItem now calls preventDefault on select so the menu (and its form) stays mounted while the POST submits. Added e2e/shell.spec.ts test that clicks Sign out with the mouse; fails without the fix, passes with it. pnpm check green.
<!-- SECTION:FINAL_SUMMARY:END -->
