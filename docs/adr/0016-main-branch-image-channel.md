---

number: 0016
title: Publish an image channel that follows main
date: 2026-12-09
status: Accepted
tags: [deployment]
---

# ADR-0016: Publish an image channel that follows main

## Context

ADR-0014 publishes an image for each release. A host that stays current with unreleased work
cannot use that channel: no release exists until a maintainer tags one. Operators of a small
installation want a host that pulls the newest merged build on a timer.

## Decision

1. Each push to `main` publishes the multi-architecture image (amd64, arm64) under the tag
   `main` and under the tag `sha-<short commit>`.
2. Each `v*` tag push still publishes the semver tags and `latest`, as ADR-0014 says. A tag push
   never moves `main`. A push to `main` never moves `latest`.
3. Runs for one ref run one at a time. An older commit never overwrites `main` after a newer
   commit published it.
4. Pull-request runs never publish.
5. Releases are the stable channel. The `main` channel runs unreleased code.
6. This ADR extends ADR-0014. It does not replace it.

## Consequences

- A host can pull `main` without a registry credential, once the operator makes the package public.
- Start-up migrations run forward only. Every pull of `main` must follow a verified database
  backup. A failed start after a migration needs a restore, not an older image.
- A `sha-` tag pins a known build, so an operator can roll the image back when the schema is
  unchanged.
- The release workflow now runs on every merge. The registry holds one image per merge commit.

## References

- ADR-0002 (no site data), ADR-0014 (container deployment).
