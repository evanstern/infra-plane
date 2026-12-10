# Feature Specification: Main-branch image channel and a complete production Compose file

**Feature Branch**: `task-14-main-image-channel`

**Created**: 2026-12-09

**Status**: Draft

**Input**: Backlog TASK-14. Operator decisions of 2026-12-09: a homelab host keeps infra-plane
current with `main` through a pull timer on that host (homelab board, out of scope here). This
repository's part is to publish an image for every merge to `main` and to ship a production
Compose file that can run every built feature.

## Context

- The release workflow publishes an image only when a `v*` tag is pushed. No tag has ever been
  pushed, so the container registry holds no infra-plane package.
- The production Compose file passes none of the slice-2 settings (model gateway, judge model,
  Akashic source, source deadline, turn limit). An operator who follows `docs/deploy.md` gets an
  Ask page that answers "model unavailable".
- The production Compose file fixes the hypervisor kind to `proxmox`. An operator cannot start
  the stack without Proxmox credentials, even to try the knowledge features first.
- ADR-0014 says "each release publishes" an image. A channel that follows `main` is a new
  decision, so it gets its own ADR.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A host can always pull the newest merged build (Priority: P1)

An operator runs infra-plane from `main`. After any pull request merges, a fresh image for that
merge commit appears in the registry under a moving `main` tag and under a tag naming the commit.
The operator's host, or an automated job on it, pulls `main` without any registry credential.

**Why this priority**: it is the whole point of the task; the homelab pull timer consumes it.

**Independent Test**: merge a change to `main`. Within the workflow's run time, an anonymous pull
of the `main` tag succeeds on an amd64 host and on an arm64 host, and the image's revision label
names the merge commit.

**Acceptance Scenarios**:

1. **Given** a merge to `main`, **When** the publish workflow finishes, **Then** the registry holds
   the image under the tag `main` and the tag `sha-<short commit>`, both for amd64 and arm64.
2. **Given** two merges in quick succession, **When** both workflows finish, **Then** `main` names
   the later merge commit, and each commit keeps its own `sha-` tag.
3. **Given** an anonymous client with no registry login, **When** it pulls `main`, **Then** the
   pull succeeds.
4. **Given** a `v*` tag push, **When** the workflow finishes, **Then** the semver tags and `latest`
   are published exactly as before, and `main` is not moved by the tag push.

---

### User Story 2 - The production Compose file runs every built feature (Priority: P1)

An operator fills in `.env` and the secret files, then starts the production Compose file. Cited
Q&A works against a real model gateway, with Akashic as a source when configured. The operator
chooses the hypervisor kind.

**Why this priority**: without it the image runs only slice 1, and the host cannot be "fully
featured".

**Independent Test**: start the production Compose file with stub values for every setting and
every secret file. `docker compose config` shows each slice-2 setting reaching the app service.
Start it again with only the slice-1 settings and no optional secret files present. It still
validates.

**Acceptance Scenarios**:

1. **Given** `.env` sets the gateway kind, URL, model and judge model, the Akashic URL, the
   source deadline and the turn limit, **When** the stack starts, **Then** the app receives each
   value unchanged.
2. **Given** a gateway key file and an Akashic token file in the secrets directory, **When** the
   stack starts, **Then** the app reads each through its `_FILE` variable, and neither value
   appears in `docker compose config` output or the environment listing.
3. **Given** a deployment that uses no gateway key and no Akashic token, **When** the operator
   starts the stack, **Then** it starts without those files and without errors about them.
4. **Given** `.env` does not set a hypervisor kind, **When** the stack starts, **Then** the kind is
   `proxmox`, as today. **Given** `.env` sets it, **Then** the app receives that value.

---

### User Story 3 - The operator knows what the main channel costs (Priority: P2)

The operator reads `docs/deploy.md` before choosing between releases and `main`. The guide says
that `main` runs unreleased code, that the server migrates its database at start-up with no
downgrade, and that a database backup must precede every pull of `main`.

**Why this priority**: an automated pull of `main` without a backup can leave a database that no
older image can read.

**Independent Test**: read `docs/deploy.md`. It names both channels, their tags, which one is
stable, and the backup-before-pull rule.

**Acceptance Scenarios**:

1. **Given** the deploy guide, **When** the operator reads the upgrade section, **Then** it
   describes the release channel and the `main` channel, and recommends releases for stability.
2. **Given** the deploy guide, **When** the operator reads about `main`, **Then** it states that
   every pull must follow a verified backup, and that a failed start after a migration needs a
   restore, not an older image.

### Edge Cases

- **Workflow fails part-way.** If the multi-arch build fails, the `main` tag keeps naming the
  previous good image; it never points at a half-pushed manifest.
- **Pull request from a fork.** Pull-request runs never publish and never receive the registry
  credential.
- **Merge storm.** Concurrent runs for older commits must not move `main` back to an older commit
  after a newer one published.
- **Package still private.** Until the operator changes the package visibility, an anonymous pull
  fails with an authorization error. The deploy guide says how to check this.
- **Optional secret set without its file.** If `.env` points the app at a gateway key file that
  does not exist, the app's existing configuration error names the variable and never the value.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: On each push to `main`, the publish workflow MUST build the image for amd64 and
  arm64 and push it tagged `main` and `sha-<short commit>`.
- **FR-002**: On each `v*` tag push, the workflow MUST keep publishing the `<major>.<minor>.<patch>`,
  `<major>.<minor>` and `latest` tags as today. A tag push MUST NOT move `main`.
- **FR-003**: Runs for an older commit MUST NOT overwrite `main` after a newer commit's run has
  published it.
- **FR-004**: Pull-request runs MUST NOT publish, and MUST NOT get write access to the registry.
- **FR-005**: Each published image MUST carry the standard source, revision and creation labels,
  so a host can tell which commit it runs.
- **FR-006**: The registry package MUST be public, so an anonymous pull of `main` succeeds.
  Visibility is an operator action (runbook OC-2), verified after the first publish.
- **FR-007**: The production Compose file MUST pass these settings from `.env` to the app:
  gateway kind, gateway URL, answering model, judge model, Akashic URL, source deadline and
  turn limit. Each MUST be optional, with the app's own default applying when unset.
- **FR-008**: The production Compose file MUST pass the gateway key and the Akashic token as
  secret files, read through `IP_LLM_API_KEY_FILE` and `IP_AKASHIC_TOKEN_FILE`.
- **FR-009**: A deployment without a gateway key or an Akashic token MUST start without creating
  those files and without a Compose error.
- **FR-010**: The production Compose file MUST take the hypervisor kind from `.env`, defaulting to
  `proxmox`.
- **FR-011**: The demo-only settings (fake hypervisor control port, fake source, fake model) MUST
  stay out of the production Compose file.
- **FR-012**: `deploy/.env.example` MUST list every new setting, commented, with placeholder
  values only.
- **FR-013**: `docs/deploy.md` MUST describe the two image channels, their tags, the
  backup-before-pull rule for `main`, the new secret files, and how to verify an anonymous pull.
- **FR-014**: A new ADR MUST record the `main` channel, state that it extends ADR-0014 without
  replacing it, and name releases as the stable channel.
- **FR-015**: No tracked file MAY contain a host name, address, account name or other site value.
  Placeholders such as `example.internal` and `<owner>` stand in.

### Key Entities

- **Image channel**: a named stream of images. *Release*: semver tags plus `latest`, moved by tag
  pushes. *Main*: the `main` tag plus one `sha-` tag per commit, moved by merges.
- **Optional secret file**: a secret the app reads through a `_FILE` variable only when its
  feature is configured.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After a merge to `main`, an anonymous client can pull the image for that merge
  commit on amd64 and on arm64 without any manual step (after the one-time visibility change).
- **SC-002**: The production Compose file validates in 100% of three configurations: slice 1
  only, slice 1 plus a gateway without a key, and every feature with every secret file.
- **SC-003**: An operator following only `docs/deploy.md` can turn on cited Q&A with Akashic
  without editing the Compose file.
- **SC-004**: The project's secret and site-data scans report no findings on the change.

## Assumptions

- The registry is GHCR under the repository owner, as ADR-0014 already states.
- The homelab pull timer (backup, pull, health check, alert) lives in the homelab repository.
  This repository only documents the backup-before-pull rule.
- "Optional secret file" handling is a deployment-file concern. The app's configuration code
  already accepts the `_FILE` variables and already refuses a missing file by naming the
  variable.
- The published image is the same image a release would publish; no build differs by channel.
