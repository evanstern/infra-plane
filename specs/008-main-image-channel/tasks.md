# Tasks: Main-branch image channel and a complete production Compose file

**Input**: `specs/008-main-image-channel/` (spec.md, plan.md).

**Tests**: `scripts/check-compose.sh` (new), `pnpm check`, `bash scripts/check-denylist.sh`.
The publish run itself is verified by the orchestrator after merge (plan.md, Verification).

## Phase 1: User Story 1 - Publish an image on every merge to main (Priority: P1)

**Goal**: `release.yml` publishes `main` and `sha-<short>` on pushes to main, keeps tag releases
unchanged, and never lets an older run overwrite `main`.

- [x] T001 [US1] In `.github/workflows/release.yml`, add `branches: [main]` and `workflow_dispatch` to the triggers, and add `concurrency: { group: release-${{ github.ref }}, cancel-in-progress: false }` (plan.md D1)
- [x] T002 [US1] In `.github/workflows/release.yml`, replace the metadata-action `tags` with the plan.md D1 set: `main` gated on the default branch, `sha-` short gated on branch refs, the two semver patterns, and `latest` gated on `v*` tags; update the header comment to name both channels
- [x] T003 [US1] Check the workflow parses: `npx --yes @action-validator/cli .github/workflows/release.yml` if it runs offline, else a YAML parse with `node -e` and a manual read of each `enable` expression against plan.md D1; record which check ran in the commit message

**Checkpoint**: the workflow file matches plan.md D1; no other workflow changed.

## Phase 2: User Story 2 - The production Compose file runs every built feature (Priority: P1)

**Goal**: `deploy/compose.yaml` passes every slice-2 setting, takes the hypervisor kind from
`.env`, reads optional secrets from a read-only mount, and a script proves three
configurations validate.

- [x] T004 [US2] In `deploy/compose.yaml`, set `IP_HYPERVISOR: ${IP_HYPERVISOR:-proxmox}` and add `IP_LLM_KIND`, `IP_LLM_URL`, `IP_LLM_MODEL`, `IP_LLM_JUDGE_MODEL`, `IP_AKASHIC_URL`, `IP_SOURCE_DEADLINE_MS`, `IP_QA_MAX_TURNS`, `IP_LLM_API_KEY_FILE` and `IP_AKASHIC_TOKEN_FILE`, each as `${VAR:-}` (plan.md D2)
- [x] T005 [US2] In `deploy/compose.yaml`, add the read-only volume `${IP_SECRETS_DIR:-./secrets}:/run/infra-plane/secrets:ro` to `app`, with a comment explaining why optional secrets use the mount and not `secrets:` (plan.md D2); update the header comment
- [x] T006 [US2] Create `scripts/check-compose.sh` (executable, `set -euo pipefail`, temp dir cleaned on exit) that validates the three configurations of plan.md D3 with `docker compose ... config --quiet`, asserts each slice-2 value reaches the `app` environment in configuration 3, and asserts no stub secret value appears in any rendered config; exit nonzero with a named failure
- [x] T007 [US2] Run `bash scripts/check-compose.sh` and make it pass; then break one assertion on purpose (for example, drop `IP_QA_MAX_TURNS` from compose), confirm the script fails naming it, and restore
- [x] T008 [US2] In `.github/workflows/ci.yml`, add a step `- run: bash scripts/check-compose.sh` to the `check` job after `pnpm check`

**Checkpoint**: `bash scripts/check-compose.sh` exits 0; `pnpm check` is green.

## Phase 3: User Story 3 - The operator knows what each channel costs (Priority: P2)

**Goal**: `.env.example`, `docs/deploy.md`, ADR-0016 and the README describe both channels, the
new settings and the backup-before-pull rule.

- [x] T009 [P] [US3] In `deploy/.env.example`, add commented entries for `IP_HYPERVISOR`, every slice-2 setting, and the two `_FILE` paths under `/run/infra-plane/secrets/`, plus `IP_IMAGE` examples for `:<version>` and `:main`; placeholders only
- [x] T010 [P] [US3] Write `docs/adr/0016-main-branch-image-channel.md` in the format of `docs/adr/README.md`, status Accepted, dated 2026-12-09: context (a host that tracks main), decision (plan.md D1 tags; releases stay the stable channel), consequences (forward-only migrations mean backup before pull; `sha-` tags pin a known build), relation to ADR-0014 (extends, does not supersede); add it to any ADR index in `docs/adr/README.md` and to the root `README.md` ADR list
- [x] T011 [US3] In `docs/deploy.md`: add an "Image channels" section (both channels, their tags, which is stable, backup before every `main` pull, no downgrade without restore, how to check an anonymous pull and what a private-package error looks like); add `llm_api_key` and `akashic_token` as optional files in Secrets with the `_FILE` paths; add `IP_HYPERVISOR` handling (an empty `pve_token_secret` file with `fake`); extend Upgrade for `main`; keep the procedural-prose style (one instruction per sentence, imperative)

**Checkpoint**: every new variable appears in `.env.example` and `docs/deploy.md`.

## Phase 4: Polish & Cross-Cutting Concerns

- [ ] T012 Run `pnpm check`, `bash scripts/check-denylist.sh` and `bash scripts/check-compose.sh`; fix any finding
- [ ] T013 Read every changed file for site data (host names, addresses, account names) and replace any with placeholders

## Dependencies

- Phase 1 and Phase 2 are independent.
- Phase 3 depends on Phase 2's final variable names and mount path.
- Phase 4 runs last.

## Dispatch grouping

- Dispatch 1: Phases 1 and 2 (small, independent, both config files).
- Dispatch 2: Phases 3 and 4.
