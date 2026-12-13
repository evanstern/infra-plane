---

number: 0115
title: An adopter manifest replaces the non-secret variables and files; secrets never in it
date: 2026-12-13
status: Accepted
tags: [architecture, configuration, adoption, secrets]
---

# ADR-0115: An adopter manifest replaces the non-secret variables and files; secrets never in it

## Context

A deployment is configured today by about 80 `IP_*` variables and about 25 `IP_*_FILE` files, each
parsed and checked in `apps/server/src/config.ts` (ADR-0014, ADR-0043). Another homelab that
adopts infra-plane has to learn all of them one by one and assemble them into Compose
environment blocks and a directory of loose files. The project rule is to assume no runtime and no
vendor, to prefer configuration to assumptions, and to document well enough that an AI assistant
can configure a deployment (TASK-74, feature map J4 and J7). Secrets stay in the vault and reach
the app by reference only (ADR-0002, ADR-0043).

Three questions were put to the operator as decision cards, and answered on 2026-12-13: the
manifest replaces the files (not a baseline under the environment), the format is YAML with JSON
accepted, and the packaging is a Compose file plus the realm CLI. This ADR records those answers.
It changes none of ADR-0014 or ADR-0043 beyond marking the non-secret variables and files as a
deprecated fallback.

## Decision

1. **One manifest replaces the variables and files.** `IP_REALM_FILE` names one manifest. It has
   `version: 1`, `settings` (non-secret `IP_*` variable names to values) and one section per
   non-secret `IP_*_FILE` configuration file, named in camelCase after its variable. A section's
   content is exactly what that file holds today, so each feature keeps its schema and its
   messages. Non-secret variables and files are a **deprecated fallback** that keeps loading: one
   that is set and that the manifest also sets (the same setting or section) fails start-up with
   one problem per clash that names both (`IP_STORAGE_FILE is set and IP_REALM_FILE: <path>:
   storage is present; remove one`), and an empty variable counts as unset. One the manifest does
   not cover still loads, and start-up logs one warning listing those variables and where each
   belongs in the manifest, with a pointer to `realm migrate`. Never deprecated and never in the
   manifest: secrets, `IP_REALM_FILE`, `IP_CATALOG_FILE` (a store the app writes) and
   `IP_PVE_CA_FILE` (a certificate path). App overlays (ADR-0043) still sit on top. A realm layer
   in front of `loadConfig` turns the manifest into the same inputs (a merged environment and
   virtual files `realm:<section>` resolved by the existing `read`), so no feature loader changes.
   Problems name `IP_REALM_FILE: <path>: <section>.<field>`. With no manifest the behaviour is the
   previous one plus the warning, and a test loads the demo configuration both ways (variables and
   files, and the manifest `realm migrate` writes from them) and asserts equal effective
   configuration.
2. **Secrets are never in the manifest.** A setting or section that would carry a secret stops
   start-up with a message naming the variable: every `*_SECRET`, `*_TOKEN`, `*_KEY` and
   `*_PASSWORD`, `IP_DATABASE_URL`, `IP_SESSION_SECRET`, and their `*_FILE` forms. One exported
   list in the contracts package holds the rule, and a test fails when a variable that
   `docs/deploy.md` calls a secret is missing from it. Sections that today name a secret by
   variable keep doing so.
3. **YAML with a published schema.** The manifest is YAML (JSON parses too), versioned, and an
   unknown top-level key is an error that names it. A JSON Schema generated from the zod schemas in
   the contracts package (ADR-0021) is checked in at `docs/realm.schema.json`, and a test fails
   when it drifts. Section content is validated by the existing loaders, which keep their zod
   schemas and messages; the generated schema describes the envelope, the known settings shape and
   each section with its docs page, and types the sections whose schema already lives in contracts.
4. **Tools around it.** `realm init|check|show|migrate` in the server image prints a starter
   manifest, checks a manifest the way start-up does, prints the effective configuration with each
   source (`realm`, `env (deprecated)`, `default`; `env` for the few variables that stay
   variables), and writes the manifest equal to an existing deployment's variables and files while
   listing the variables that can then be removed. Settings > Realm shows the same view to owners,
   read only. The adopter Compose file passes `IP_REALM_FILE` and secrets only and mounts the
   manifest read-only, and `docs/adopting.md` walks an adopter through it.

## Consequences

- An adopter writes one file and supplies secrets as files; the tool tells them every problem
  before start-up.
- Every existing deployment keeps working with the same effective configuration and one warning
  line. Moving to a manifest is `realm migrate`, then removing the listed variables; a variable
  left set that the manifest also sets stops start-up rather than silently winning.
- The catalog file (`IP_CATALOG_FILE`) has no section: it is a store the app writes, not
  configuration. `IP_PVE_CA_FILE` names a certificate and stays a variable.
- The effective view reads the original environment and manifest at start-up; changing either
  needs a restart, as before.
- The deprecated fallback is not removed here. A later ADR can end it once deployments have moved.
- Section schemas are not duplicated into the JSON Schema. An editor gets the envelope, the
  settings names and the docs links; the detailed field checks come from `realm check`.
- The configuration records, in the app, where each value came from, so a surprise value can be
  traced to the manifest, a deprecated variable or file, or a default.

## References

- ADR-0002, ADR-0014, ADR-0021, ADR-0043
- `specs/125-adopter-manifest/`, `docs/adopting.md`, `docs/realm.schema.json`
