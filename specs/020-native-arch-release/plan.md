# Implementation Plan: Native per-architecture release builds

**Spec**: `specs/020-native-arch-release/spec.md` · **Card**: TASK-28

## D1 — Workflow shape

Keep the header comment, the `name`, the workflow-level `permissions` and the `concurrency`
block. Update the header comment to say each architecture builds natively and doc-only pushes
skip. Replace the single `image` job with two jobs.

Triggers:

```yaml
on:
  push:
    branches: [main]
    tags: ["v*"]
    paths-ignore:
      - "backlog/**"
      - "docs/**"
      - "specs/**"
      - "**/*.md"
  workflow_dispatch:
```

One `push` event carries both `branches` and `tags`. GitHub does not evaluate path filters for
tag pushes, so tags always build. Do not split the push trigger.

### Job `build` (matrix)

```yaml
strategy:
  fail-fast: true
  matrix:
    include:
      - platform: linux/amd64
        runner: ubuntu-latest
      - platform: linux/arm64
        runner: ubuntu-24.04-arm
runs-on: ${{ matrix.runner }}
permissions: { contents: read, packages: write }
```

Steps, in order:

1. Set `PLATFORM_PAIR` in `$GITHUB_ENV` to the platform with `/` replaced by `-`
   (`linux-amd64`, `linux-arm64`).
2. `actions/checkout` (existing pin).
3. `docker/setup-buildx-action` (existing pin). No QEMU.
4. `docker/login-action` (existing pin, same inputs).
5. `docker/metadata-action` (existing pin) with `images: ghcr.io/${{ github.repository }}` only,
   no `tags` input. Its labels go on the per-platform image.
6. `docker/build-push-action` (existing pin), `id: build`, with:
   - `context: .`
   - `platforms: ${{ matrix.platform }}`
   - `labels: ${{ steps.meta.outputs.labels }}`
   - `outputs: type=image,name=ghcr.io/${{ github.repository }},push-by-digest=true,name-canonical=true,push=true`
   - `cache-from: type=gha,scope=release-${{ env.PLATFORM_PAIR }}`
   - `cache-to: type=gha,mode=max,scope=release-${{ env.PLATFORM_PAIR }}`
   - No `tags`, no `push` input (the `outputs` line pushes).
7. Write the digest to a file: `mkdir -p ${{ runner.temp }}/digests`, then
   `digest="${{ steps.build.outputs.digest }}"; touch "${{ runner.temp }}/digests/${digest#sha256:}"`.
8. `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2` (the pin
   `ci.yml` already uses) with `name: digests-${{ env.PLATFORM_PAIR }}`,
   `path: ${{ runner.temp }}/digests/*`, `if-no-files-found: error`, `retention-days: 1`.

### Job `merge`

```yaml
needs: build
runs-on: ubuntu-latest
permissions: { contents: read, packages: write }
```

Steps, in order:

1. `actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2` with
   `path: ${{ runner.temp }}/digests`, `pattern: digests-*`, `merge-multiple: true`.
2. `docker/setup-buildx-action` (existing pin).
3. `docker/login-action` (existing pin, same inputs).
4. `docker/metadata-action` (existing pin), `id: meta`, with `images` and the **existing five
   `tags` lines byte-identical**.
5. Create the manifest list, in `working-directory: ${{ runner.temp }}/digests`:
   ```bash
   docker buildx imagetools create $(jq -cr '.tags | map("-t " + .) | join(" ")' <<< "$DOCKER_METADATA_OUTPUT_JSON") \
     $(printf 'ghcr.io/${{ github.repository }}@sha256:%s ' *)
   ```
6. Inspect: `docker buildx imagetools inspect ghcr.io/${{ github.repository }}:${{ steps.meta.outputs.version }}`.

`imagetools create` copies the per-platform manifests (and their attestation manifests) into one
index; the tag set comes from the same metadata-action configuration as before.

## D2 — ADR-0017

Write `docs/adr/0017-native-builds-and-doc-only-skip.md`, status Accepted, dated 2026-12-10, in
the `docs/adr/README.md` format. Decision: each architecture builds on a native runner and the
digests merge into one manifest list; a push to `main` whose changed files all match
`backlog/**`, `docs/**`, `specs/**` or `**/*.md` publishes nothing, so `main` and `sha-` tags
exist only for commits that change the image's inputs (`.dockerignore` already excludes those
paths); tag pushes always publish. It amends ADR-0016 decision 1 and its "one image per merge
commit" consequence; ADR-0016's other decisions stand. Because the README forbids rewriting an
accepted ADR and its status vocabulary has no "Amended", ADR-0017 states that it extends
ADR-0016 (as ADR-0016 extends ADR-0014) and ADR-0016's file stays untouched. Add ADR-0017 to the
index table in `docs/adr/README.md`, and to the root `README.md` ADR list if one exists.

## D3 — docs/deploy.md

In "Image channels", change the Main row's "Moves when" to say a merge that changes code or
build files. Add one sentence under the table: a merge that changes only `backlog/`, `docs/`,
`specs/` or Markdown files publishes no image, so not every merge commit has a `sha-` tag. Keep
the procedural-prose style.

## Verification

- Pre-merge: parse the YAML (`node -e` with the repo's yaml parser, or
  `npx --yes @action-validator/cli` / `actionlint` via `go run` or docker if available); record
  which ran. Read every `enable` expression against D1. Run `pnpm check` only if a non-doc file
  outside `.github/` changed (none should). Run `bash scripts/check-denylist.sh`.
- Post-merge (orchestrator): the merge commit changes `release.yml`, so it triggers a run. Check
  `docker buildx imagetools inspect ghcr.io/<owner>/infra-plane:main` lists both platforms and
  record the wall time from the job timings, queue wait excluded.
