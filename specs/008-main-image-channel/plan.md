# Implementation Plan: Main-branch image channel and a complete production Compose file

**Branch**: `task-14-main-image-channel` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/008-main-image-channel/spec.md`

## Summary

Extend `.github/workflows/release.yml` so that a push to `main` publishes the same multi-arch
image as a release, tagged `main` and `sha-<short>`. Tag pushes keep their semver and `latest`
tags. Complete `deploy/compose.yaml` with the slice-2 settings, an `IP_HYPERVISOR` taken from
`.env`, and optional secret files read from a read-only mount of the secrets directory. Add a
Compose validation script that CI runs in three configurations. Document both channels in
`docs/deploy.md` and record the channel in ADR-0016. No application code changes.

## Technical Context

**Language/Version**: GitHub Actions YAML, Docker Compose v2 YAML, Bash, Markdown.

**Primary Dependencies**: `docker/metadata-action` v6, `docker/build-push-action` v7 (already
SHA-pinned in `release.yml`).

**Storage**: none. The database is untouched; the migration rule is only documented.

**Testing**: `scripts/check-compose.sh` (new) runs `docker compose config` in three
configurations; CI runs it. `pnpm check` must stay green. The publish workflow itself is
verified after merge (see Verification).

**Target Platform**: GHCR, linux/amd64 and linux/arm64 hosts running Docker Compose.

**Project Type**: deployment and CI plumbing for the existing monorepo.

**Constraints**: no site data in tracked files; actions stay SHA-pinned; no rebases.

## Constitution Check

Checked against `.specify/memory/constitution.md`.

- **I. No site-specific or personal data.** Pass. Placeholders only (`example.internal`,
  `<owner>`). The denylist check and gitleaks run on the PR.
- **II. Ports and adapters.** Not affected. No port or adapter changes.
- **III. Gate every write at the tool.** Not affected. The image's behaviour is unchanged.
- **IV. Cite or abstain.** Not affected. The Compose file only passes existing settings.
- **V. Vertical slices, done in full.** Pass. The task completes the deployment path for slices
  1 and 2; it adds no partial feature.
- **Decision records.** ADR-0016 records the new channel. It extends ADR-0014 rather than
  replacing it, because releases keep publishing as ADR-0014 says.

## Design

### D1. Workflow triggers and tags (FR-001 to FR-005)

- Triggers: `push` to `branches: [main]` and `tags: ["v*"]`, plus `workflow_dispatch` for a
  manual republish. No `pull_request` trigger, so fork PRs never publish (FR-004).
- `docker/metadata-action` tags:
  - `type=raw,value=main,enable={{is_default_branch}}`. A tag push never moves `main` (FR-002).
  - `type=sha,prefix=sha-,format=short,enable=${{ github.ref_type == 'branch' }}`.
  - `type=semver,pattern={{version}}` and `type=semver,pattern={{major}}.{{minor}}`. These fire
    only on tag pushes.
  - `type=raw,value=latest,enable=${{ startsWith(github.ref, 'refs/tags/v') }}`. Today `latest`
    is unconditional, which would move it on every main push.
- `concurrency: { group: release-${{ github.ref }}, cancel-in-progress: false }`. Runs for the
  same ref serialize. GitHub keeps only the newest pending run, so an older commit can never
  publish after a newer one (FR-003).
- The metadata action already emits the OCI `source`, `revision` and `created` labels (FR-005).
- `build-push-action` pushes each manifest list only after both platforms build, so a failed
  build leaves `main` at the previous image.

### D2. Compose file (FR-007 to FR-011)

- `IP_HYPERVISOR: ${IP_HYPERVISOR:-proxmox}`. With `fake`, the Proxmox variables stay empty and
  the app refuses them only when the kind is `proxmox`. `pve_token_secret` stays a required
  secret: an operator on `fake` creates an empty file. This is documented. It is not worth a
  second mechanism.
- Add `IP_LLM_KIND`, `IP_LLM_URL`, `IP_LLM_MODEL`, `IP_LLM_JUDGE_MODEL`, `IP_AKASHIC_URL`,
  `IP_SOURCE_DEADLINE_MS` and `IP_QA_MAX_TURNS`, each as `${VAR:-}`. The app's config treats an
  empty value as unset (`apps/server/src/config.ts`, the `v === ""` normalisation), so the app's
  own defaults apply.
- Optional secrets: mount `${IP_SECRETS_DIR:-./secrets}` read-only at
  `/run/infra-plane/secrets`. Pass `IP_LLM_API_KEY_FILE: ${IP_LLM_API_KEY_FILE:-}` and
  `IP_AKASHIC_TOKEN_FILE: ${IP_AKASHIC_TOKEN_FILE:-}`. The operator sets each to
  `/run/infra-plane/secrets/<file>` only when that file exists. The config skips an empty
  `_FILE` path, so an unset variable needs no file (FR-009). A Compose `secrets:` entry would
  fail when its file is missing, which is why the optional ones use the mount.
  The mount exposes no new secret to the app: it already holds `database_url`, which contains
  the database password.
- Demo-only variables (`IP_FAKE_*`, `IP_FAKE_SOURCE*`) stay out (FR-011).

### D3. Compose validation (SC-002)

`scripts/check-compose.sh` creates a temporary secrets directory with stub files and a
temporary env file, then runs `docker compose -f deploy/compose.yaml --env-file <tmp> config
--quiet` in three configurations:

1. Slice 1 only: required settings, no optional secret files, `IP_HYPERVISOR` unset.
2. A gateway without a key: `IP_LLM_KIND=openai`, URL and model set, no key file, and
   `IP_HYPERVISOR=fake`.
3. Every feature: every setting and both optional secret files present, with the `_FILE`
   variables pointing at them.

The script also asserts on the rendered config. Each slice-2 value must reach the `app`
service's environment. No stub secret value may appear in the rendered config. CI runs the
script in the `check` job, which has Docker on `ubuntu-latest`.

### D4. Documentation and ADR (FR-012 to FR-014)

- `deploy/.env.example`: commented entries for each new setting, the two `_FILE` paths, and
  `IP_IMAGE` examples for both channels.
- `docs/deploy.md`:
  - add the optional secret files to the Secrets section;
  - add an "Image channels" section (release vs `main`, tags, stability, the backup-before-pull
    rule, forward-only migrations, how to check an anonymous pull);
  - extend Upgrade to cover `main`;
  - add `IP_HYPERVISOR` to the Compose description.
- `docs/adr/0016-main-branch-image-channel.md` in the README's format, status Accepted. List it
  in `docs/adr/README.md` if that file has an index, and in the root `README.md` ADR list.

## Verification

- Before the PR: `pnpm check`, `bash scripts/check-denylist.sh`, `bash scripts/check-compose.sh`.
- After merge (orchestrator; runbook OC-2):
  1. Confirm the push-to-main run published `main` and `sha-<short>` for both platforms with
     `docker buildx imagetools inspect`.
  2. The operator sets the package public.
  3. Run an anonymous `docker pull` of `:main` with no login.
  4. Record the result on the card.

## Project Structure

```text
.github/workflows/release.yml   # D1
.github/workflows/ci.yml        # D3: run check-compose.sh
deploy/compose.yaml             # D2
deploy/.env.example             # D4
scripts/check-compose.sh        # D3 (new)
docs/deploy.md                  # D4
docs/adr/0016-main-branch-image-channel.md  # D4 (new)
README.md                       # D4: ADR list
```

## Complexity Tracking

None. No constitution violations.
