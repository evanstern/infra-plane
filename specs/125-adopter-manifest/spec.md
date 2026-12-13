# Feature Specification: Adopter manifest

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-74 · **Spec:** 125 · **ADR:** 0115
**Status:** Draft. Built on the recommended answers to three decision cards posted 2026-12-13
(relation to today's config, format, packaging); updated when the operator answers.

## Context

Another homelab should adopt infra-plane by writing one manifest of hosts, conventions, sources and
document locations, with no code change (TASK-74; feature map J4, J7). Today a deployment is
configured by about 80 `IP_*` variables and about 25 `IP_*_FILE` files, each parsed and
schema-checked in `apps/server/src/config.ts` (`loadConfig(env, read)`), with app overlays for some
of them (ADR-0043). Evan's rules: never assume a runtime or vendor; more configuration and fewer
assumptions, with very good docs so AI-guided setup can configure it; choices configurable in the
app and/or by config; secrets stay in the vault and reach the app only by reference (ADR-0002,
ADR-0043).

## Design decisions

- **D1. One realm manifest, the old ways still work.** `IP_REALM_FILE` names one manifest. It has
  - `settings:` a map of non-secret `IP_*` variable names to values (strings, numbers, booleans,
    lists joined as today's variable expects), and
  - one section per non-secret config file, named in camelCase after its variable
    (`IP_MCP_UPSTREAMS_FILE` → `mcpUpstreams`, `IP_STORAGE_FILE` → `storage`, and so on). A
    section's content is exactly what that file holds today, so it reuses today's schema and
    messages unchanged.
  - Precedence per variable: the process environment wins, then the manifest. A variable set in
    the environment overrides the manifest's setting or section as a whole (no deep merge). App
    overlays (ADR-0043) still sit on top of whatever the baseline is.
  - Implementation: a realm layer in front of `loadConfig` turns the manifest into the same
    inputs: a merged env (manifest settings fill unset variables) and virtual files
    (`realm:<section>`) that the existing `read` resolves to the section's content. No feature
    loader changes. Problems name `IP_REALM_FILE: <path>: <section>.<path>` instead of a file.
- **D2. Secrets are never in the manifest.** A setting or section that would carry a secret is
  refused at start-up with a message naming the variable: every `*_SECRET`, `*_TOKEN`, `*_KEY`,
  `*_PASSWORD`, `IP_DATABASE_URL` and `IP_SESSION_SECRET`, and their `*_FILE` forms. The secret
  table is one exported list in contracts with a test that every secret variable in
  `docs/deploy.md` is in it. Manifest sections that today name a secret by variable (for example a
  header's `env` reference) keep doing so.
- **D3. Format.** YAML; JSON parses too (YAML is a superset). The manifest has a version,
  `version: 1`, and an unknown top-level key is an error that names it. A JSON Schema generated
  from the zod schemas (packages/contracts, ADR-0021) is checked in at `docs/realm.schema.json`;
  a test fails when it drifts from the schemas. Sections whose schema lives only in config.ts move
  their zod schema to contracts if needed for the JSON Schema; their messages stay the same.
- **D4. Realm CLI.** `infra-plane realm <init|check|show>` in the server image
  (`node dist/realm.js`, also as `docker compose run --rm infra-plane realm check`):
  - `init` writes a commented starter manifest (all sections present, commented out, each with a
    one-line description and its docs page) to stdout or `--out`; it never overwrites a file.
  - `check` runs the same load as start-up against a manifest plus the current environment, prints
    every problem, and exits 1 on any; it never contacts a target.
  - `show` prints the effective configuration: each variable and section with its source
    (`env`, `realm`, `default`), secrets as `name: set` or `name: missing`, never a value.
- **D5. Settings view.** Settings > Realm (operator only, read-only per product SPEC §12, §14.6)
  shows the same effective view as `realm show`: sections with their source, the manifest path,
  and secrets by name with set/missing. Editing stays where it is today (app overlays).
- **D6. Packaging.** `deploy/compose.yaml` is the documented adopter Compose file: one service plus
  Postgres, the manifest mounted read-only at `/config/realm.yaml` with `IP_REALM_FILE` set,
  secrets from an env file or Docker secrets the adopter fills from their vault. No site values.
  `docs/adopting.md` walks an adopter from zero to a running app: get the Compose file, `realm
  init`, fill sections (linking each adapter's docs page), `realm check`, start, verify. The demo
  stays as it is.
- **D7. Evan's deployment keeps working unchanged.** With no `IP_REALM_FILE`, behaviour is exactly
  today's. A test loads the demo configuration both ways (variables and files, and an equivalent
  manifest) and asserts equal effective config.
- **D8. ADR-0115** records D1-D3 (manifest as a baseline layer below the environment, secrets
  never in it, YAML with a published schema).

## Acceptance criteria

1. An adopter configures a full deployment from one manifest plus secrets, with no code change.
2. `realm check` reports every problem in a broken manifest without starting the app, and the
   start-up check reports the same problems.
3. `realm show` and Settings > Realm show each value's source and never a secret value.
4. A deployment without a manifest behaves as before.
5. The adopter Compose file and docs/adopting.md take an adopter from zero to a running app.

## Tests

- Realm layer: settings fill unset variables; env overrides a setting and a section; virtual
  section files reach the existing loaders; a secret in the manifest is refused by name; unknown
  key and wrong version refused; problems name the manifest path and section.
- Equivalence: demo config via variables/files equals the same via manifest.
- JSON Schema drift test; secret-table coverage test against docs/deploy.md.
- CLI: init output parses and passes check once uncommented examples are valid; check exits 1 with
  problems; show prints sources and no secret values.
- Web: Settings > Realm renders sources and set/missing secrets; e2e opens it in the demo.
