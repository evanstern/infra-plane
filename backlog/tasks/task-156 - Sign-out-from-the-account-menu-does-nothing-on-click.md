---
id: TASK-156
title: Sign out from the account menu does nothing on click
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-13T18:49:57Z'
updated_date: '2026-12-13T18:50:09Z'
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
- [ ] #1 Clicking Sign out in the account menu posts /auth/sign-out and ends the session
- [ ] #2 An e2e test clicks Sign out and lands signed out
<!-- AC:END -->
