---
id: TASK-217
title: The published image has no git program, so IP_MEMORY=git stops the start
status: To Do
assignee: []
created_date: '2026-12-17T15:50:00Z'
labels:
  - bug
  - memory
dependencies: []
priority: high
ordinal: 195000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The git memory adapter (TASK-206, ADR-0134) runs the git program. The runtime stage of the Dockerfile installs only openssh-client, and the production container has no git (checked on 2026-12-17 on the image of commit dbb67e90). docs/memory/git.md says that a missing git program stops the start. So a deployment of the published image cannot turn the memory wiki on, and trying it takes the app down until the setting is removed. Found while preparing live test 56.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The published image holds the git program and runs it as the node user
- [ ] #2 A check on the built image, not only on the repository, starts the app with IP_MEMORY=git and a writable directory, and proposes and accepts one note
- [ ] #3 docs/memory/git.md says that the directory must be a persistent volume that the container's user can write to
<!-- AC:END -->
