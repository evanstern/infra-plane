---
id: TASK-217
title: The published image has no git program, so IP_MEMORY=git stops the start
status: Done
assignee: []
created_date: '2026-12-17T15:50:00Z'
updated_date: '2026-12-17T18:15:04Z'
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
- [x] #1 The published image holds the git program and runs it as the node user
- [x] #2 A check on the built image, not only on the repository, starts the app with IP_MEMORY=git and a writable directory, and proposes and accepts one note
- [x] #3 docs/memory/git.md says that the directory must be a persistent volume that the container's user can write to
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Dockerfile runtime stage: install git beside openssh-client (no-install-recommends); set safe.directory handling so the node user can run git in a mounted dir it owns (no global '*' unless needed; document). 2. Built-image check: deploy/compose.demo.yaml (the image CI e2e builds and runs) turns on IP_MEMORY=git with a named volume writable by node; a startup check that git runs; an e2e walk (e2e/memory.spec.ts) that has the demo assistant propose a note, accepts it from the Inbox, and sees it under Accepted on /memory. Must be run locally before the PR if possible, else rely on CI e2e. 3. docs/memory/git.md: the directory must be a persistent volume the container user (node, uid 1000) can write; compose example. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
AC #1 and #2 are proven by CI's e2e job, which builds the image from the Dockerfile (deploy/compose.demo.yaml, now with IP_MEMORY=git on a node-owned named volume) and runs e2e/memory.spec.ts against it; docker can't run in this container. Ticked after CI e2e passes.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
CI e2e on the built image passed the memory walk; the Q&A walk then failed because memory search matched stopwords. Fixed: memory search drops stopwords/short terms; qa walk expects memory among searched sources.

CI e2e on 8cef41ab passed the memory walk on the built image (git present, IP_MEMORY=git, note proposed and accepted). Flake fix: delegation-keycloak contract harness used a 200 ms timeout for every request; a cold first fetch on a starved runner exceeded it (reproduced 12/20 on one pinned core). Raised to 2000 ms and the adapter keeps the fetch error as cause (0e26241a).
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The runtime image now installs git and makes /var/lib/infra-plane/memory owned by node; memory-git passes safe.directory per call. The demo compose runs IP_MEMORY=git on a named volume and a new e2e walk proposes and accepts a note against the built image. docs/memory/git.md says the directory must be a persistent volume the container user can write. Memory search drops stopwords and short terms. Also fixed a timing flake in the delegation-keycloak contract test.
<!-- SECTION:FINAL_SUMMARY:END -->
