# Feature Specification: Release workflow builds each architecture natively and skips doc-only pushes

**Feature Branch**: `task-28-native-arch-release`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-28. The first push-to-main release run (48466875249, started
2026-12-10T03:46Z) ran for more than 80 minutes. Most of that time was the arm64 `pnpm install`
and `tsc` under QEMU emulation. Every board-sync push to `main` queues another full rebuild.

## Context

- `.github/workflows/release.yml` runs one `ubuntu-latest` job. It builds
  `linux/amd64,linux/arm64` with QEMU and pushes the tags that `docker/metadata-action` computes.
- GitHub offers native arm64 runners (`ubuntu-24.04-arm`) for public repositories.
- The workflow-level concurrency group `release-${{ github.ref }}` keeps only the newest pending
  run per ref (ADR-0016 decision 3). Doc-only and board-only pushes still queue a full build.
- `.dockerignore` already excludes `backlog`, `specs`, `docs` and `*.md` (except `README.md`, which
  the runtime stage does not copy). A push that changes only those paths produces the same image.
- ADR-0016 decision 1 says each push to `main` publishes an image. Skipping doc-only pushes
  changes that rule, so a new ADR records it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A merge to main publishes both architectures quickly (Priority: P1)

An operator's amd64 host pulls `:main` on a timer. After a code change merges, the multi-arch
`:main` image is in the registry in minutes, not more than an hour.

**Independent Test**: after merge, a release run on `main` succeeds, and
`docker buildx imagetools inspect ghcr.io/<owner>/infra-plane:main` lists `linux/amd64` and
`linux/arm64`. The run's wall time is recorded on the card.

**Acceptance Scenarios**:

1. **Given** a push to `main` that changes code, **When** the release workflow runs, **Then** the
   amd64 image builds on `ubuntu-latest` and the arm64 image builds on `ubuntu-24.04-arm`, with no
   QEMU step.
2. **Given** both builds finish, **When** the merge job runs, **Then** the registry holds one
   manifest list under `main` and `sha-<short commit>`, listing both platforms.
3. **Given** a `v*` tag push, **When** the workflow runs, **Then** it publishes the semver tags and
   `latest` for both platforms, and it does not move `main`.
4. **Given** a second run on the same ref, **When** it builds, **Then** each architecture reads
   its own gha cache scope, and one architecture never overwrites the other's cache.

### User Story 2 - Doc-only pushes do not rebuild (Priority: P1)

A board sync, a spec or a docs edit merges to `main`. No release run starts, so it never queues
behind or displaces a code build.

**Independent Test**: read the trigger block against the GitHub path-filter rules (below).

**Acceptance Scenarios**:

1. **Given** a push to `main` whose changed files all match `backlog/**`, `docs/**`, `specs/**`
   or `**/*.md`, **When** GitHub evaluates triggers, **Then** the release workflow does not run.
2. **Given** a push to `main` that changes at least one other file, **When** GitHub evaluates
   triggers, **Then** the workflow runs.
3. **Given** a `v*` tag push, **When** GitHub evaluates triggers, **Then** the workflow runs.
   GitHub's workflow-syntax reference says path filters are not evaluated for pushes of tags.
4. **Given** `workflow_dispatch`, **When** an operator starts it, **Then** the workflow runs.

### Edge Cases

- A push of more than 1,000 commits, or a diff that times out, always runs the workflow (GitHub
  behaviour). That is acceptable.
- One architecture fails: the merge job does not run, so no tag moves to a half-built image.
- Pull requests never trigger this workflow (unchanged).

## Requirements *(mandatory)*

- **FR-001**: The workflow MUST build each platform on its native runner: `linux/amd64` on
  `ubuntu-latest`, `linux/arm64` on `ubuntu-24.04-arm`.
- **FR-002**: The workflow MUST NOT use `docker/setup-qemu-action`.
- **FR-003**: Each build job MUST push by digest only (no tags), with the OCI labels from
  `docker/metadata-action` on the per-platform image.
- **FR-004**: A merge job MUST create the manifest list with `docker buildx imagetools create`
  under exactly the tags the current metadata-action `tags` input produces. The five tag lines
  stay byte-identical.
- **FR-005**: The gha cache MUST use one scope per platform on both `cache-from` and `cache-to`.
- **FR-006**: The push trigger for `main` MUST carry `paths-ignore` for `backlog/**`, `docs/**`,
  `specs/**` and `**/*.md`. The `tags: ["v*"]` trigger and `workflow_dispatch` stay.
- **FR-007**: The workflow-level `concurrency` block MUST stay unchanged.
- **FR-008**: Every third-party action MUST be pinned by commit SHA with a version comment.
- **FR-009**: ADR-0017 MUST record the doc-only skip and the native build. `docs/deploy.md` MUST
  say when the `main` channel moves.

## Success Criteria *(mandatory)*

- **SC-001**: The first post-merge run on `main` publishes a manifest list with `linux/amd64` and
  `linux/arm64`.
- **SC-002**: That run's wall time (first job start to last job end, queue wait excluded) is a
  fraction of run 48466875249's.
- **SC-003**: A board-sync push to `main` after merge starts no release run.

## Out of Scope

- Changing tags, channels, or the registry.
- Changing `ci.yml`.
- Pushing a `v*` tag to test the release channel.
