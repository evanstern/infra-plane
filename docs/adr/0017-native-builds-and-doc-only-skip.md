---

number: 0017
title: Build each architecture natively and skip doc-only pushes
date: 2026-12-10
status: Accepted
tags: [deployment]
---

# ADR-0017: Build each architecture natively and skip doc-only pushes

## Context

ADR-0016 publishes the multi-architecture image on every push to `main`. The first run built
both architectures on one amd64 runner with QEMU. The arm64 install and compile under emulation
took more than 80 minutes. Board syncs, specs and docs edits queued the same full rebuild,
although `.dockerignore` already excludes those paths from the image.

## Decision

1. Each architecture builds on a native runner. amd64 builds on `ubuntu-latest`. arm64 builds on
   `ubuntu-24.04-arm`. The workflow has no QEMU step.
2. Each build job pushes its image by digest. A merge job joins the digests into one manifest list
   under the tags that ADR-0014 and ADR-0016 define.
3. A push to `main` whose changed files all match `backlog/**`, `docs/**`, `specs/**` or
   `**/*.md` publishes nothing. The `main` and `sha-` tags exist only for commits that change the
   image's inputs.
4. A `v*` tag push always publishes. GitHub does not evaluate path filters for tag pushes.
5. This ADR extends ADR-0016, as ADR-0016 extends ADR-0014. It amends decision 1 and the "one
   image per merge commit" consequence of ADR-0016. The other ADR-0016 decisions stand.

## Consequences

- A code change reaches the registry in minutes instead of more than an hour.
- Not every merge commit has a `sha-` tag. A doc-only merge leaves `main` on the previous image.
- A failed build on one architecture stops the merge job, so no tag moves to a half-built image.
- The workflow depends on GitHub-hosted arm64 runners for public repositories.
- A mixed push that changes both docs and code still publishes.

## References

- ADR-0014 (container deployment), ADR-0016 (main-branch image channel).
