# Adopt infra-plane with a realm manifest

This page takes you from nothing to a running infra-plane, configured by one manifest and a few
secrets, with no code change (ADR-0115, spec 125). The manifest holds your hosts, conventions,
sources and document locations. Secrets never go in it.

The page is written to be followed by a person or by an AI assistant: every step names a command
and what it should print, and every section links to the page that holds its format.

## 1. What you need

- A machine with Docker and Docker Compose.
- An OIDC provider and a client for infra-plane (`docs/deploy.md`, "OIDC provider").
- A hypervisor it can reach, or `IP_HYPERVISOR=fake` to look around first.
- A vault or password manager that holds your secrets. infra-plane reads secrets from environment
  variables or secret files and never stores them in the manifest.

## 2. Get the Compose file

`deploy/compose.yaml` is the adopter Compose file: the app and PostgreSQL, the manifest mounted
read-only at `/config/realm.yaml` with `IP_REALM_FILE` set, and secrets as files. It passes no
non-secret `IP_*` variable: those belong in the manifest. It holds no site values. Copy it,
`deploy/.env.example` (the image, the manifest path and optional secret file paths) and nothing
else from `deploy/` into your own directory.

## 3. Write the manifest

Print a starter, with every section and the usual settings present and commented out (uncomment
what you use):

```
docker run --rm ghcr.io/example-owner/infra-plane:latest node apps/server/dist/realm.js init > realm.yaml
```

`realm init --out <file>` writes the file itself and never overwrites one that exists. The manifest
is YAML (JSON parses too). Its shape:

```yaml
version: 1
settings:
  IP_PUBLIC_URL: https://infra-plane.example.internal
  IP_OIDC_ISSUER: https://id.example.internal
  IP_OIDC_CLIENT_ID: infra-plane
  IP_OIDC_OPERATOR_SUBJECTS: [subject-one, subject-two]
  IP_HYPERVISOR: proxmox
  IP_PVE_URL: https://pve.example.internal:8006
  IP_PVE_TOKEN_ID: infra-plane@pve!adopt
storage:
  # The same content the IP_STORAGE_FILE file holds; format in docs/storage.md.
```

- `version` is `1`. A different version stops start-up.
- `settings` maps non-secret `IP_*` variable names (the table in `docs/deploy.md`) to values: a
  string, a number, a boolean, or a list that is joined with commas.
- Every other key is a section. A section holds exactly what the matching file holds today, so its
  format and its error messages are the ones on its docs page. An unknown key stops start-up and
  names the key.
- Editor help: point your editor at `docs/realm.schema.json` for completion and checking.

### The sections

| Section          | Replaces                  | What it holds                                                                                                       | Format                   |
| ---------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `media`          | `IP_MEDIA_FILE`           | Media servers for the transcode view.                                                                               | `docs/deploy.md`         |
| `llm`            | `IP_LLM_FILE`             | Model providers, the model of each role, and the local-only switch.                                                 | `docs/models.md`         |
| `mcpSources`     | `IP_MCP_SOURCES_FILE`     | MCP search and fetch servers used as context sources.                                                               | `docs/mcp-sources.md`    |
| `runtimeHosts`   | `IP_RUNTIME_HOSTS_FILE`   | Workload-runtime hosts reached through a relay.                                                                     | `docs/runtime-relay.md`  |
| `healthSources`  | `IP_HEALTH_SOURCES_FILE`  | Health and metrics sources.                                                                                         | `docs/health-sources.md` |
| `logs`           | `IP_LOGS_FILE`            | The central log store, label mapping and limits.                                                                    | `docs/logs.md`           |
| `mcpUpstreams`   | `IP_MCP_UPSTREAMS_FILE`   | Internal MCP servers behind the auth gateway.                                                                       | `docs/mcp-gateway.md`    |
| `storage`        | `IP_STORAGE_FILE`         | Storage instances, mount probes, declared mounts and forecast settings.                                             | `docs/storage.md`        |
| `expiry`         | `IP_EXPIRY_FILE`          | Expiry watch sources (certificates, domains, VPN keys) and windows.                                                 | `docs/expiry.md`         |
| `plugins`        | `IP_PLUGINS_FILE`         | Out-of-process adapter plugins, reached by address.                                                                 | `docs/plugins.md`        |
| `alerts`         | `IP_ALERTS_FILE`          | Alert senders, notifiers, routes and detectors.                                                                     | `docs/alerts.md`         |
| `hygieneHosts`   | `IP_HYGIENE_HOSTS_FILE`   | Hosts to read hygiene facts from over SSH.                                                                          | `docs/host-hygiene.md`   |
| `certRenewal`    | `IP_CERT_RENEWAL_FILE`    | Certificate renewal entries (renew and reload commands per host).                                                   | `docs/cert-renewal.md`   |
| `drills`         | `IP_DRILLS_FILE`          | The checks of each restore drill.                                                                                   | `docs/restore-drills.md` |
| `desiredState`   | `IP_DESIRED_STATE_FILE`   | Desired-state sources (declared stacks and files).                                                                  | `docs/desired-state.md`  |
| `secrets`        | `IP_SECRETS_FILE`         | Secret inventory sources (names only, never values).                                                                | `docs/secrets.md`        |
| `deploy`         | `IP_DEPLOY_FILE`          | Deploy runners.                                                                                                     | `docs/deploy-runners.md` |
| `iac`            | `IP_IAC_FILE`             | IaC drift workspaces and provisioning profiles.                                                                     | `docs/iac-runners.md`    |
| `network`        | `IP_NETWORK_FILE`         | Proxy routes and DNS records.                                                                                       | `docs/proxy-routes.md`   |
| `imageUpdates`   | `IP_IMAGE_UPDATES_FILE`   | Available image update sources.                                                                                     | `docs/image-updates.md`  |
| `backupSubjects` | `IP_BACKUP_SUBJECTS_FILE` | Backup defaults and per-service intervals.                                                                          | `docs/backups.md`        |
| `backupSkip`     | `IP_BACKUP_SKIP_FILE`     | Backup skip list (the baseline for the app overlay).                                                                | `docs/backups.md`        |
| `authzPolicy`    | `IP_AUTHZ_POLICY_FILE`    | Extra Cedar policy text added to the shipped base policies (needs IP_AUTHZ=cedar). Write it as a YAML block string. | `docs/authorization.md`  |
| `authzBindings`  | `IP_AUTHZ_BINDINGS_FILE`  | Role bindings to seed (needs IP_AUTHZ=cedar).                                                                       | `docs/authorization.md`  |
| `wikis`          | `IP_WIKIS_FILE`           | Wikis the docs tools read besides the bundled help wiki.                                                            | `docs/wikis.md`          |
| `auditExport`    | `IP_AUDIT_EXPORT_FILE`    | Where the audit log is pushed as OpenTelemetry spans (headers by secret reference).                                 | `docs/audit-export.md`   |
| `discovery`      | `IP_DISCOVERY_FILE`       | Network discovery instances, scan allow list and source of truth.                                                   | `docs/discovery.md`      |

`IP_CATALOG_FILE` has no section: the catalog file is a store the app writes (`docs/service-catalog.md`),
so it stays a variable (set it under `settings`, or in the environment) with a path on a writable
volume. `IP_PVE_CA_FILE` stays a variable too: it names a certificate file you mount.

### Adapters you run yourself: plugins

An adapter for a monitor, log store or expiry source that infra-plane does not ship can run as a
separate server you operate, and be named from the `plugins` section and from a source with
`kind: plugin`. No change to infra-plane is needed. See `docs/plugins.md`, and check one with
`realm plugin-check <name>`.

## 4. Precedence

The manifest replaces the non-secret `IP_*` variables and `IP_*_FILE` files. They still load as a
deprecated fallback, with these rules:

- A non-secret variable (or `IP_*_FILE`) that is set and that the manifest also sets fails start-up,
  with one problem per clash that names both, for example
  `IP_STORAGE_FILE is set and IP_REALM_FILE: /config/realm.yaml: storage is present; remove one`.
  An empty variable counts as unset. There is no deep merge and no silent winner.
- A non-secret variable or file the manifest does not cover keeps loading, and start-up logs one
  warning that lists each such variable and where it belongs in the manifest.
- With no manifest the app reads its variables and files as before, plus the same warning line.
- Not deprecated and never in a migrated manifest: secrets, `IP_REALM_FILE`, `IP_CATALOG_FILE` and
  `IP_PVE_CA_FILE`, and variables that are not part of the configuration (such as the demo
  controls).

App overlays (ADR-0043: backup skip, MCP servers, host access and so on) still sit on top of the
manifest.

### Move an existing deployment: `realm migrate`

```
node apps/server/dist/realm.js migrate --out realm.yaml
```

`migrate` reads the non-secret variables and `IP_*_FILE` files in its environment and writes the
equal manifest: a `settings` map plus each file's content as its section (the authz policy text as
a text section). It never writes a secret and never overwrites a file. It then lists the variables
you can remove once the manifest is mounted, on standard error when the manifest goes to standard
output. Mount the manifest, set `IP_REALM_FILE`, remove the listed variables, run `realm check`.

## 5. Secrets

These never go in the manifest, and a manifest that names one stops start-up with a message that
names the variable (`settings.IP_SESSION_SECRET: refused`):

- `IP_DATABASE_URL`, `IP_SESSION_SECRET`, `IP_OIDC_CLIENT_SECRET`, `IP_PVE_TOKEN_SECRET`,
  `IP_PVE_CONSOLE_PASSWORD`, `IP_LLM_API_KEY`, `IP_AKASHIC_TOKEN`, `IP_GITHUB_TOKEN`,
  `IP_PAPERCLIP_API_KEY`, `IP_OPENCLAW_TOKEN`, `IP_BROKER_GITHUB_APP_KEY_FILE`;
- any variable that ends in `_SECRET`, `_TOKEN`, `_KEY` or `_PASSWORD`, and their `_FILE` forms.

Give them to the container as files (`IP_<NAME>_FILE`, `docs/deploy.md`, "Secrets") filled from your
vault. A manifest section that points at a secret by variable name (a header's `env`, a source's
`tokenEnv`) keeps doing so: the section names the variable, the container receives the value.

## 6. Check

```
docker compose -f deploy/compose.yaml run --rm app node apps/server/dist/realm.js check
```

`check` runs the same load as start-up against your manifest and the current environment, prints
every problem it finds and exits 1 if there is any. It never contacts a target (`plugin-check` below is the exception, and only for the plugin you name). A problem in a
section reads `IP_REALM_FILE: <path>: <section>.<field>: <message>`. Start-up prints the same
problems and refuses to start.

`realm plugin-check <name>` is the one command that does contact a target: it calls the named
plugin's read tools once (`docs/plugins.md`) and prints pass or fail per tool.

To see what the app will use, run `realm show`: each section and variable with its source
(`realm`, `env (deprecated)`, `env` or `default`; `env` marks the few variables that stay
variables). A secret prints as `set` or `missing`, never its value. The same
view is in the app at Settings, Realm (owners only, read only).

## 7. Start and verify

```
docker compose -f deploy/compose.yaml up -d
docker compose -f deploy/compose.yaml ps
```

Both services should show `healthy`. Open `IP_PUBLIC_URL`, sign in, and open Settings, Realm: every
section you filled in reads Manifest, and the secrets you provided read `set`. Then read each
adapter's docs page (the Format column above) for what to expect on its page in the app.

## 8. Change something later

Edit the manifest, run `realm check`, restart the app. Settings that the app
lets you edit (people and access, host access, MCP servers, backup skip) are edited in the app and
stay on top of the manifest.

## Without a manifest

Nothing else changes: with `IP_REALM_FILE` unset the app reads its variables and files exactly as
before, and logs the one deprecation warning that points at `realm migrate`.
