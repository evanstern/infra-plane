# Deploy infra-plane

This guide covers a production deployment with Docker Compose. It also covers the demo stack.
The image is configured only through `IP_*` environment variables and secret files (ADR-0014).

## Try the demo first

The demo stack needs no real infrastructure. It uses a fake OIDC issuer, a fake hypervisor, a
scripted fake model and a scripted fake document source.
Every secret in it is public. Never expose it to a network you do not control.

1. Run `docker compose -f deploy/compose.demo.yaml up --build`.
2. Open `http://localhost:8080`.
3. Sign in. The fake issuer has no login form. It signs in the user named by `DEMO_USER`.
4. To sign in as the viewer, run
   `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`.
5. Stop the stack with `docker compose -f deploy/compose.demo.yaml down -v`.

The browser and the app container both reach the issuer at `http://issuer.localhost:9400`.
The browser resolves `*.localhost` to the loopback address. The app container resolves the same
name through a network alias on the issuer container. Browsers that do not resolve `*.localhost`
need an `/etc/hosts` entry that maps `issuer.localhost` to `127.0.0.1`.

## Environment variables

Six variables hold secrets. Each has a `_FILE` form. The `_FILE` form holds the path of a file
that contains the value. A trailing newline in the file is ignored. Never set both forms.

| Variable                                               | Required                                   | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `IP_PORT`                                              | no                                         | Listening port. Default `8080`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `IP_PUBLIC_URL`                                        | yes                                        | Origin the browser uses, without a trailing slash. Sets the OIDC redirect URI.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_DATABASE_URL` / `IP_DATABASE_URL_FILE`             | yes                                        | PostgreSQL connection URL. Secret.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_SESSION_SECRET` / `IP_SESSION_SECRET_FILE`         | yes                                        | Random string, at least 32 characters. Secret.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_OIDC_ISSUER`                                       | yes                                        | Issuer URL of the identity provider.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `IP_OIDC_CLIENT_ID`                                    | yes                                        | OIDC client id.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `IP_OIDC_CLIENT_SECRET` / `IP_OIDC_CLIENT_SECRET_FILE` | yes                                        | OIDC client secret. Secret.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_OIDC_GROUPS_CLAIM`                                 | no                                         | Name of the groups claim. Default `groups`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_OIDC_OPERATOR_GROUP`                               | one of two                                 | Group whose members are operators.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_OIDC_OPERATOR_SUBJECTS`                            | one of two                                 | Comma-separated subjects that are operators.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `IP_OIDC_ALLOW_INSECURE_HTTP`                          | no                                         | Allow a plain-HTTP issuer. Refused when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_PLAN_TTL_MINUTES`                                  | no                                         | Minutes a plan stays approvable. Whole number, 1 to 120. Default `15`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `IP_TIMEZONE`                                          | no                                         | IANA time zone for schedules' times of day, for example `Europe/Berlin`. Default `UTC`. An unknown name stops startup.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `IP_HYPERVISOR`                                        | no                                         | `proxmox` or `fake`. Default `proxmox`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `IP_PVE_URL`                                           | with `proxmox`                             | Proxmox API URL, for example `https://pve.example.internal:8006`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `IP_PVE_TOKEN_ID`                                      | with `proxmox`                             | Token id, for example `infra-plane@pve!compose`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `IP_PVE_TOKEN_SECRET` / `IP_PVE_TOKEN_SECRET_FILE`     | with `proxmox`                             | Token secret. Secret. Must not contain whitespace.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_PVE_CA_FILE`                                       | no                                         | Path of a PEM file that holds the Proxmox CA.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `IP_PVE_INSECURE_TLS`                                  | no                                         | Skip Proxmox certificate checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `IP_PVE_CONSOLE_USER`                                  | no                                         | The console-only Proxmox user (for example `console@pve`) for the VM console (spec 062); set together with `IP_PVE_CONSOLE_PASSWORD`. Unset: the console is off for Proxmox. Setup in `docs/console.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `IP_PVE_CONSOLE_PASSWORD`                              | no                                         | That user's password; also read from `IP_PVE_CONSOLE_PASSWORD_FILE`. Never logged, stored or sent to the browser.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `IP_DISK_CEILING_GIB`                                  | no                                         | Largest disk size, in GiB, a disk-growth plan may ask for. Whole number, 1 or more. Unset: no ceiling.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `IP_MEDIA_FILE`                                        | no                                         | Path of a JSON file that lists media servers (kind `emby`), each with `name`, `url`, `tokenEnv` (the environment variable that holds its API key) and `entity` (`vm:<vmid>` or `stack:<host>/<stack>`, where it runs). Unset: no transcode view.                                                                                                                                                                                                                                                                                                                                                                                                 |
| `IP_MEDIA`                                             | no                                         | Demo only: `fake` configures a fake media server placed on the demo's GPU VM. Not allowed together with `IP_MEDIA_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `IP_FAKE_CONTROL_PORT`                                 | no                                         | Demo only, with `IP_HYPERVISOR=fake`: port that stops and starts fake VMs. Refused with `proxmox`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_RUNTIME_HOSTS_FILE`                                | no                                         | Path of a JSON file that lists workload-runtime hosts; format in `docs/runtime-relay.md`. Unset: the runtime feature is absent everywhere.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `IP_RUNTIME`                                           | no                                         | Demo only: `fake` configures two fake runtime hosts placed on the fake hypervisor's VMs. Not allowed together with `IP_RUNTIME_HOSTS_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `IP_RUNTIME_POLL_SECONDS`                              | no                                         | Seconds between runtime inventory polls. Whole number, 5 to 3600. Default `30`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `IP_RUNTIME_CONTROL_PORT`                              | no                                         | Demo only, with `IP_RUNTIME=fake` or fake hosts: port that stops, starts and changes fake workloads.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `IP_HEALTH_SOURCES_FILE`                               | no                                         | Path of a JSON file that lists health sources (kinds `gatus`, `beszel`); format in `docs/health-sources.md`. Credentials are named by environment variables in the file (`tokenEnv`, `usernameEnv`, `passwordEnv`, `identityEnv`), never written in it; an unset variable refuses start-up by name. Unset with no runtime host: the health report is empty.                                                                                                                                                                                                                                                                                      |
| `IP_HEALTH`                                            | no                                         | Demo only: `fake` configures fake check and metrics sources placed on the fake VMs and runtime stacks. Not allowed together with `IP_HEALTH_SOURCES_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `IP_LOGS_FILE`                                         | no                                         | Path of a JSON file that names the central log store (kinds `loki`, `victorialogs`), the label mapping and the limits; format in `docs/logs.md`. The credential is named by an environment variable in the file, never written in it. Unset: no Logs report and no store-backed Logs tabs.                                                                                                                                                                                                                                                                                                                                                       |
| `IP_LOGS`                                              | no                                         | Demo only: `fake` configures a fake log store with two days of lines on the demo entities. Not allowed together with `IP_LOGS_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `IP_LOGS_CONTROL_PORT`                                 | no                                         | Demo only, with `IP_LOGS=fake`: port that adds a line to the fake store or makes it unreachable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `IP_MCP_UPSTREAMS_FILE`                                | no                                         | Path of a YAML or JSON file that lists the internal MCP servers behind the auth gateway (`/mcp/gateway/<name>`): name, URL, tool policy, timeout and headers; format in `docs/mcp-gateway.md`. A header's value is named by an environment variable, never written in the file. Servers can also be added in the app (Settings, MCP servers), which overrides the file field by field. Unset: only servers added in the app.                                                                                                                                                                                                                     |
| `IP_MCP_UPSTREAMS`                                     | no                                         | Demo only: `fake` serves one built-in upstream, `demo`, in process, behind the gateway. Not allowed together with `IP_MCP_UPSTREAMS_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `IP_MCP_UPSTREAMS_CONTROL_PORT`                        | no                                         | Demo only, with `IP_MCP_UPSTREAMS=fake`: port that makes the demo upstream slow or down and lists what reached it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_AGENT_RUNTIME`                                     | no                                         | Selects the agent runtime that is configured at start-up: `fake` (demo only: a scripted agent; not allowed when `NODE_ENV=production`), `paperclip` or `openclaw` (spec 079; set the variables below, setup in `docs/agent-runtimes.md`). Unset: no runtime is configured at start-up, and Hermes (and any other kind on offer) is added in Settings, Agent runtimes. One runtime at a time.                                                                                                                                                                                                                                                     |
| `IP_PAPERCLIP_URL`                                     | with `paperclip`                           | Base URL of the Paperclip server (an http(s) URL, without `/api`). Required when `IP_AGENT_RUNTIME=paperclip`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_PAPERCLIP_API_KEY`                                 | with `paperclip`                           | The Paperclip agent API key, sent as a bearer token. Read from the environment only (or `IP_PAPERCLIP_API_KEY_FILE`); never logged or shown. Required when `IP_AGENT_RUNTIME=paperclip`.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `IP_PAPERCLIP_COMPANY`                                 | with `paperclip`                           | The Paperclip company (its id) that issues are created in. Required when `IP_AGENT_RUNTIME=paperclip`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `IP_PAPERCLIP_PROJECT`                                 | no                                         | The Paperclip project (its id) issues are filed under. Unset: no project.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `IP_PAPERCLIP_AGENT`                                   | with `paperclip`                           | The Paperclip agent (its id or shortname) that issues are assigned to. Required when `IP_AGENT_RUNTIME=paperclip`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_PAPERCLIP_FIXTURE_PORT`                            | no                                         | Demo and e2e only, with `IP_AGENT_RUNTIME=paperclip`: loopback port on which the app starts a built-in fixture Paperclip (set `IP_PAPERCLIP_URL` to `http://127.0.0.1:<port>` and `IP_PAPERCLIP_API_KEY` and `IP_PAPERCLIP_COMPANY` to anything). Not allowed when `NODE_ENV=production`; used by `deploy/compose.paperclip.yaml`.                                                                                                                                                                                                                                                                                                               |
| `IP_OPENCLAW_URL`                                      | with `openclaw`                            | URL of the OpenClaw gateway (`ws`, `wss`, `http` or `https`). Required when `IP_AGENT_RUNTIME=openclaw`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `IP_OPENCLAW_TOKEN`                                    | with `openclaw`                            | The gateway token, sent in the connect frame. Read from the environment only (or `IP_OPENCLAW_TOKEN_FILE`); never logged or shown. Required when `IP_AGENT_RUNTIME=openclaw`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `IP_OPENCLAW_AGENT`                                    | no                                         | The OpenClaw agent id that runs are started as. Unset: the gateway's default agent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `IP_ALERTS_FILE`                                       | no                                         | Path of a YAML or JSON file with senders, notifiers, routes and detectors; format in `docs/alerts.md`. Tokens are named by environment variables in the file (`tokenEnv`); an unset variable refuses start-up by name. Unset: alerts and detectors are absent and every `/api/alerts` route is 404.                                                                                                                                                                                                                                                                                                                                              |
| `IP_ALERTS`                                            | no                                         | Demo only: `fake` configures a fake notifier, a sender `demo` (token `demo-token`), a default route and one detector of each kind. Not allowed together with `IP_ALERTS_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `IP_HEALTH_POLL_SECONDS`                               | no                                         | Seconds between health source polls. Whole number, 5 to 3600. Default `60`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_STORAGE_FILE`                                      | no                                         | Path of a JSON file for storage health (spec 060): instances (each with optional declared `shares`, spec 082), mount probes, declared client mounts, sampling and forecast settings; format in `docs/storage.md`. Credentials are named by environment variables in the file, never written in it; an unset variable refuses start-up by name. Unset: the storage routes answer 404 and the pages show nothing.                                                                                                                                                                                                                                  |
| `IP_STORAGE`                                           | no                                         | Demo only: `fake` configures two fake storage instances (one a plain reader with a declared share it cannot see), a fake mount probe with three client mounts and 60 days of seeded capacity history. Not allowed together with `IP_STORAGE_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                |
| `IP_STORAGE_CONTROL_PORT`, `IP_MOUNT_CONTROL_PORT`     | no                                         | Demo only, with `IP_STORAGE=fake`: ports that change the fake storage (volume status and use, a share's use, hiding or granting a share, the access mode) and the fake mount probe (a stale mount, a remount outcome). Refused otherwise.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `IP_EXPIRY_FILE`                                       | no                                         | Path of a JSON file for expiry watch (spec 065): sources (`tls`, `rdap`, `tailscale`), `windows`, `tunnelDownAfterMinutes` and `collectEvery`; format and one section per adapter in `docs/expiry.md`. A Tailscale API key is named by an environment variable in the file, never written in it; an unset variable refuses start-up by name. Unset: the expiry routes answer empty and the pages show nothing.                                                                                                                                                                                                                                   |
| `IP_EXPIRY`                                            | no                                         | Demo only: `fake` configures one fake expiry source (a certificate in each state, a domain, a VPN key and two tunnels). Not allowed together with `IP_EXPIRY_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_EXPIRY_CONTROL_PORT`                               | no                                         | Demo only, with `IP_EXPIRY=fake`: port that moves the fake source's dates and tunnels (advance time, renew an item, set a tunnel, go unreachable), so a demo or an e2e run can make time pass. Refused otherwise.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `IP_HYGIENE_HOSTS_FILE`                                | no                                         | Path of a JSON file that lists hosts to read hygiene facts from over SSH; format and account setup in `docs/host-hygiene.md`. The key is named by an environment variable (`identityEnv`), never written in the file; an unset one refuses start-up by name. A target may add `patch: {user, identityEnv}` to allow patch plans for that VM (a separate account and key, one fixed script under sudo; ADR-0042, `docs/host-hygiene.md` section 5); its variable is checked the same way. Unset: absent.                                                                                                                                          |
| `IP_HYGIENE`                                           | no                                         | `ssh` turns on SSH collection and patching with hosts set up only in the app (Settings, Host access; `docs/host-hygiene.md`, "Set up hosts in the app"), with no file; a hosts file implies `ssh`, and its hosts can be overridden in the app. Each key is named by an environment variable that holds it; the app stores only the name. `fake` is demo only: fake host facts and fake patching on the fake hypervisor's VMs, with the host access settings read-only. `fake` is not allowed together with `IP_HYGIENE_HOSTS_FILE`, or when `NODE_ENV=production`.                                                                               |
| `IP_DRILL`                                             | no                                         | `proxmox` or `fake`. Turns on restore drills (spec 049, `docs/restore-drills.md`). `proxmox` needs `IP_HYPERVISOR=proxmox`, `IP_DRILL_VMID_RANGE`, `IP_DRILL_NODE` and `IP_DRILL_STORAGE`, and reuses the hypervisor connection and its secret. `fake` is demo only and is refused when `NODE_ENV=production`. Unset: drills are absent.                                                                                                                                                                                                                                                                                                         |
| `IP_DRILL_VMID_RANGE`                                  | with `proxmox`                             | The VM ids the drill adapter may use and touch, such as `9900-9949` (first-last, both included, from 100, at most 1000 ids). No other VM may sit in it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `IP_DRILL_NODE`                                        | with `proxmox`                             | The hypervisor node the throwaway VMs are restored on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `IP_DRILL_STORAGE`                                     | with `proxmox`                             | The storage the restored disks go to.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `IP_DRILL_POOL`                                        | no                                         | The resource pool the throwaway VM joins, so the drill rights sit on the pool and survive tear-down (spec 080). Letters, digits, dot, underscore, hyphen. You create the pool; the app grants no right. Only with `IP_DRILL=proxmox`.                                                                                                                                                                                                                                                                                                                                                                                                            |
| `IP_DRILL_MEMORY_MIB`                                  | no                                         | Memory limit of the throwaway VM in MiB, a whole number from 512 to 1048576. A bigger VM is cut to it and its balloon is turned off. Only with `IP_DRILL=proxmox`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_DRILL_RESTORE_TIMEOUT_MIN`                         | no                                         | Minutes the restore task may take, a whole number from 5 to 1440. Default 120. Only with `IP_DRILL=proxmox`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `IP_DRILLS_FILE`                                       | no                                         | Path of a JSON file that declares the checks of each VM's drill: `[{ "subject": "vm:<vmid>", "bootTimeoutSec": 300, "files": [{ "path": "...", "sha256": "..." }], "checks": [] }]` (in-guest `checks`: command, http, database); `service:<name>` entries (files and command checks only) drive archive drills. A VM without an entry gets the boot and guest-agent checks only. Format in `docs/restore-drills.md`. Only with `IP_DRILL`.                                                                                                                                                                                                      |
| `IP_DRILL_ARCHIVE`                                     | no                                         | `ssh` or `fake`. Turns on archive drills (spec 082, ADR-0047, `docs/restore-drills.md`, "Archive drills"), independent of `IP_DRILL`. `ssh` needs `IP_DRILL_ARCHIVE_HOST`, `IP_DRILL_ARCHIVE_BASE`, `IP_BACKUP_ARCHIVE_DIR` and host access (`IP_HYGIENE=ssh`) with a `drill` account. `fake` is demo only and is refused when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                            |
| `IP_RUNBOOK_COMMANDS`                                  | no                                         | `ssh` or `fake`. Turns on host command cells in runbooks (spec 119, ADR-0075, `docs/runbooks.md`, "Host command cells"): an operator's runbook run may propose a shell command as a plan, run as the host's `runbook` account. `ssh` needs host access (`IP_HYGIENE=ssh` or a hosts file) with a `runbook` account (`docs/host-hygiene.md`). `fake` is demo only and is refused when `NODE_ENV=production`. Unset: command cells show as off.                                                                                                                                                                                                    |
| `IP_BROKER_PROXMOX`                                    | no                                         | `static` (default), `mint` or `fake`. `mint` makes each apply on a VM use a Proxmox API token created for it, scoped by `IP_BROKER_PVE_ROLE`, that expires and is deleted afterwards (spec 115, ADR-0101, `docs/credentials.md`). `static` keeps the configured token. `fake` is demo only and is refused when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                            |
| `IP_BROKER_PVE_ROLE`                                   | with `mint`                                | Name of the Proxmox role granted to each minted token on the plan's paths, for example `InfraPlaneApply`. See `docs/credentials.md` for the privileges it needs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `IP_BROKER_GITHUB`                                     | no                                         | `static` (default), `app` or `fake`. `app` makes each pull request use a GitHub App installation token limited to that repository. `fake` is demo only and is refused when `NODE_ENV=production`. `app` needs `IP_CHANGE_REPOS` or `IP_AGENT_PR_REPOS`.                                                                                                                                                                                                                                                                                                                                                                                          |
| `IP_BROKER_GITHUB_APP_ID`                              | with `app`                                 | The GitHub App's id.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `IP_BROKER_GITHUB_APP_KEY_FILE`                        | with `app`, unless `IP_BROKER_ROOT_GITHUB` | Path of the App's private key (PEM) file. Secret; mount it read-only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `IP_BROKER_GITHUB_INSTALLATION_ID`                     | no                                         | The App's installation id. Unset: looked up per repository.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_VAULTWARDEN_SERVE_URL`                             | no                                         | URL of a `bw serve` endpoint, for root secrets kept in Vaultwarden (`docs/credentials.md`, "Vaultwarden").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `IP_BROKER_ROOT_PROXMOX`                               | no                                         | Where the Proxmox root token comes from: unset reads the `IP_PVE_TOKEN_ID` and `IP_PVE_TOKEN_SECRET` variables; `<item>/<field>` reads a Vaultwarden item instead (the value is `user@realm!name=secret`) and needs `IP_VAULTWARDEN_SERVE_URL`. Only with `mint`.                                                                                                                                                                                                                                                                                                                                                                                |
| `IP_BROKER_ROOT_GITHUB`                                | no                                         | `<item>/<field>` of the Vaultwarden item that holds the GitHub App private key (PEM), instead of `IP_BROKER_GITHUB_APP_KEY_FILE`. Needs `IP_VAULTWARDEN_SERVE_URL`. Only with `app`.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `IP_DRILL_ARCHIVE_HOST`                                | with `ssh`                                 | The host entity that runs archive drills, such as `vm:<vmid>`; it must be set up in host access with a `drill` account.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `IP_DRILL_ARCHIVE_BASE`                                | with `ssh`                                 | Absolute path of the folder on the drill host that the drill account owns; each drill uses a `drill-<id>` folder inside it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_DRILL_ARCHIVE_MAX_GB`                              | no                                         | Largest archive a drill will copy, in GB (1 to 10000). Default 50.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_SAFETY_SNAPSHOT_KEEP`                              | no                                         | How many safety snapshots of one VM are kept (spec 050). Whole number from 1 to 50. Default 3. Older ones are proposed for deletion by the clean-up job.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS`                      | no                                         | How old a safety snapshot may get before the clean-up job proposes it for deletion. Whole number from 1 to 3650. Default 30. The newest safety snapshot of a VM is never proposed.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_CATALOG`                                           | no                                         | `akashic`, `file` or `fake`. The service catalog behind the service pages and the coverage matrix. `akashic` keeps one curated entry per service in Akashic and needs `IP_AKASHIC_URL` (and `IP_AKASHIC_TOKEN` when the endpoint needs one); start-up is refused without them. `file` reads and writes `IP_CATALOG_FILE`. `fake` is demo only (a seeded in-memory catalog; not allowed when `NODE_ENV=production`). Unset with no `IP_CATALOG_FILE`: no catalog; the service pages show the plain list and the matrix is empty.                                                                                                                  |
| `IP_CATALOG_FILE`                                      | no                                         | Path of the catalog file (JSON, `{ "services": [...] }`; written atomically; a missing file is an empty catalog). Setting it alone selects `IP_CATALOG=file`. Not allowed with `IP_CATALOG=akashic` or `fake`.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_DEPENDENCY_SOURCES`                                | no                                         | Comma list of `hypervisor`, `runtime` and `catalog`: the sources the dependency map and every plan's blast radius read. Default (unset): every source whose port is configured. An unknown name refuses start-up and the message names `docs/dependencies.md`, which has one section per source. A source switched off is not read; one switched on that fails is listed as missing.                                                                                                                                                                                                                                                             |
| `IP_DESIRED_STATE_FILE`                                | no                                         | Path of a JSON file that lists desired-state sources (adapters `iac-dir`, `catalog`, `fake`); format, every key and a verification step per adapter in `docs/desired-state.md`. A file that is not valid refuses start-up, naming the key. Unset: no Drift report data; `GET /api/drift` answers an empty report.                                                                                                                                                                                                                                                                                                                                |
| `IP_DESIRED_STATE`                                     | no                                         | Demo only: `fake` configures one fake declared source for the demo runtime's stacks (the Drift report shows three seeded drifts). Not allowed together with `IP_DESIRED_STATE_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `IP_DEPLOY_FILE`                                       | no                                         | Path of a JSON file that lists deploy runners (kinds `ansible`, `compose`, `script`, `fake`) and which stacks each one serves; format, every key and a verification step per runner in `docs/deploy-runners.md`. A file that is not valid refuses start-up, naming the key. The file holds no secret: a token is named by `tokenEnv`. Unset: stacks cannot be deployed; the Deploy action explains how to turn it on.                                                                                                                                                                                                                            |
| `IP_DEPLOY`                                            | no                                         | Demo only: `fake` configures a fake deploy runner for the demo stacks (a deploy and a rollback succeed; one stack fails with a redacted log). Not allowed together with `IP_DEPLOY_FILE`, or when `NODE_ENV=production`. Writes only against fakes.                                                                                                                                                                                                                                                                                                                                                                                              |
| `IP_IAC_FILE`                                          | no                                         | Path of a JSON file that lists IaC workspaces (adapters `terraform`, which runs `terraform` or `tofu`, and `fake`) for scheduled drift checks, and the `host/stack` keys opted in to reconcile by configuration; format, every key, a copy-paste example and a verification step per adapter in `docs/iac-runners.md` and `docs/drift-checks.md`. A file that is not valid refuses start-up, naming the key. The file holds no secret: the tool's credentials are named by `env` and read from the environment. A missing binary does not stop start-up. Unset: no IaC drift (stack and config drift still come from the desired-state sources). |
| `IP_IAC`                                               | no                                         | Demo only: `fake` configures two fake IaC workspaces for the demo (`network` in sync, `compute` drifted). Not allowed together with `IP_IAC_FILE`, or when `NODE_ENV=production`. Reads only against fakes.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_PROVISIONING_CONTROL_PORT`                         | no                                         | Demo only: a local port (with `IP_IAC=fake`) whose `POST /pulls/<n>/merge` and `/close` stand in for the forge's merge and close buttons, for the provisioning walk. Refused without `IP_IAC=fake` and when `NODE_ENV=production`. Not published outside the demo compose file's loopback mapping.                                                                                                                                                                                                                                                                                                                                               |
| `IP_SECRETS_FILE`                                      | no                                         | Path of a JSON file that lists secret sources (adapters `stack-refs`, `vaultwarden`, `fake`) with mapping and rotation rules; format, every key and a verification step per adapter in `docs/secrets.md`. A file that is not valid refuses start-up, naming the key. The file holds no secret: a token is named by `tokenEnv`. Unset: no inventory data; `GET /api/secrets` answers an empty inventory.                                                                                                                                                                                                                                          |
| `IP_SECRETS`                                           | no                                         | Demo only: `fake` configures a fake source of secret names and ages with demo rotation rules (the Secrets page shows every state). Not allowed together with `IP_SECRETS_FILE`, or when `NODE_ENV=production`.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_NETWORK_FILE`                                      | no                                         | Path of a JSON file that lists proxy instances (adapters `traefik-file`, `fake`), DNS instances (adapters `pihole`, `fake`) and the path of the declarations file; format, every key and a verification step per adapter in `docs/proxy-routes.md` and `docs/dns-records.md`. A file that is not valid refuses start-up, naming the key. The file holds no secret: a Pi-hole app password is named by `passwordEnv` or `passwordFile`. Unset: routes and DNS records are not managed; `GET /api/network/routes` answers no rows.                                                                                                                 |
| `IP_NETWORK`                                           | no                                         | Demo only: `fake` configures a fake proxy and a fake DNS server for the demo (the Routes and DNS records tabs show every state). Not allowed together with `IP_NETWORK_FILE`, or when `NODE_ENV=production`. Writes only against fakes.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `IP_IMAGE_UPDATES_FILE`                                | no                                         | Path of a JSON file that lists image update sources (adapters `renovate-pr`, `registry`, `fake`); format, every key and a verification step per adapter in `docs/image-updates.md`. A file that is not valid refuses start-up, naming the key. The file holds no secret: a registry password is named by `passwordEnv`. Unset: the Updates page lists nothing.                                                                                                                                                                                                                                                                                   |
| `IP_IMAGE_UPDATES`                                     | no                                         | Demo only: `fake` configures a fake update source and a fake forge for the demo (the Updates page shows every state). Not allowed together with `IP_IMAGE_UPDATES_FILE`, or when `NODE_ENV=production`. Writes only against fakes.                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_LLM_KIND`                                          | no                                         | `openai` or `fake`. Unset: the Ask page answers "model unavailable". `fake` is demo only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `IP_LLM_URL`                                           | with `openai`                              | API base of the OpenAI-compatible gateway, for example `https://llm.example.internal/v1`. The adapter appends `/chat/completions`. Refused if it already ends in `/chat/completions`.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `IP_LLM_API_KEY` / `IP_LLM_API_KEY_FILE`               | no                                         | Gateway credential. Secret.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_LLM_MODEL`                                         | with `openai`                              | Answering model name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `IP_LLM_JUDGE_MODEL`                                   | no                                         | Model that checks citations (level 3). Default: the answering model.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `IP_LLM_TOOL_CALLING`                                  | no                                         | `true` lets the model call the read tools while it answers (spec 038). Needs a model with function calling. Default `false`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `IP_QA_JUDGE_MAX_TOKENS`                               | no                                         | Token budget for each citation check (level 3), 16 to 4096. Default `256`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `IP_AKASHIC_URL`                                       | no                                         | Akashic MCP endpoint. Unset: the Akashic source is off. The live source is always on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `IP_AKASHIC_TOKEN` / `IP_AKASHIC_TOKEN_FILE`           | no                                         | Akashic bearer token. Secret.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `IP_HISTORY_REPOS`                                     | no                                         | Comma-separated `owner/name` pairs whose commits and pull requests become the `history` source (spec 070, `docs/history-source.md`). Unset: the source is off. A malformed or repeated entry refuses start-up.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_GITHUB_TOKEN` / `IP_GITHUB_TOKEN_FILE`             | with `IP_HISTORY_REPOS`                    | Read-only token for the repositories (fine-grained: Contents, Pull requests and Metadata, all read). Secret.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `IP_GITHUB_API_URL`                                    | no                                         | GitHub API root. Default `https://api.github.com`; Enterprise Server is `https://<host>/api/v3`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `IP_MCP_SOURCES_FILE`                                  | no                                         | Path of a JSON file that lists MCP search/fetch servers as context sources (spec 071, `docs/mcp-sources.md`). Each entry names the environment variable that holds its token (`tokenEnv`, which also has a `_FILE` twin), never the token; an unset variable refuses start-up by name. Every configured source is searched for every question; `personal` is a label (shown in Settings and on the Sources line). Unset: no MCP sources.                                                                                                                                                                                                         |
| `IP_SOURCE_DEADLINE_MS`                                | no                                         | Deadline for each source call, 100 to 60000. Default `4000`. A source that misses it is named.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_ENGINE_UNREACHABLE_AFTER`                          | no                                         | A context engine reads unreachable after this many failed searches in a row (a whole number, 1 or more; spec 085). Default `3`. It closes on the next search that answers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `IP_ENGINE_SLOW_FRACTION`                              | no                                         | A context engine reads slow when the median of its last 10 searches is over this fraction of its deadline (above 0, up to 1). Default `0.5`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `IP_QA_MAX_TURNS`                                      | no                                         | Turn limit per conversation, 1 to 100. Default `10`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `IP_FAKE_SOURCE`                                       | no                                         | Demo only: a scripted document source named `docs` instead of Akashic, a fake `history` source with demo commits and pull requests, and a fake personal source `notes`. Refused with `IP_AKASHIC_URL`.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `IP_EVAL_SETS`                                         | no                                         | Golden sets for Settings > Answer quality (spec 068): comma-separated `name=path` pairs, for example `site=/etc/infra-plane/evals/site.json`. Each file is a golden set (schema in `evals/golden/demo.json`) whose own `name` equals the pair's name. Checked at start-up with errors that name the set and rule; a changed file takes a restart. Keep the files outside the repository. With `IP_FAKE_SOURCE=true` the repo's `demo` set is offered too, and `demo` is a reserved name.                                                                                                                                                         |
| `IP_FAKE_SOURCE_CONTROL_PORT`                          | no                                         | Demo only, with `IP_FAKE_SOURCE=true`: port that changes the fake source (`pnpm demo:qa`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `IP_BACKUP_ARCHIVE_DIR`                                | no                                         | Directory of backup archives, one folder per service. Unset: the archive source is off. Mount it read-only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_BACKUP_SUBJECTS_FILE`                              | no                                         | Path of the declared list (JSON). Unset: no services are declared.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `IP_BACKUP_REFRESH_SEC`                                | no                                         | Seconds between backup reads, 30 to 3600. Default `300`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `IP_BACKUP_VERIFY_BYTES`                               | no                                         | Bytes of archive to hash per pass, 0 or more. Default `2147483648` (2 GiB).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_BACKUP_PROOF_MAX_AGE_DAYS`                         | no                                         | Days after which a restore proof counts as stale, 1 to 3650. Default `180`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_BACKUP_VM_STORAGE`                                 | no                                         | Storage that "Back up now" targets when a plan names none.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `IP_BACKUP_STEP_DEADLINE_MIN`                          | no                                         | Minutes a `vm.backup` step may run, 15 to 1440. Default `240`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `IP_BACKUP_SKIP_FILE`                                  | no                                         | Path of the skip list (JSON array of `{vmid, disk, reason}`). Unset: no disk is skipped. See "Skipped disks".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `IP_BACKUP_WARN_SIZE_GB`                               | no                                         | A `vm.backup` plan estimated above this size carries a warning that the approval must override. Units of 10^9 bytes, 0 to 100000. Default `200`. `0` turns the warning off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_BACKUP_FLEECING_STORAGE`                           | no                                         | A local Proxmox storage for fleecing. Set: each backup the app starts uses it. Unset: no fleecing option is sent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `IP_KNOWLEDGE_STORE`                                   | no                                         | `akashic` or `fake`. Where captured lessons and decisions are written (spec 072, `docs/knowledge-capture.md`). `akashic` reuses `IP_AKASHIC_URL` and `IP_AKASHIC_TOKEN`; start-up is refused without `IP_AKASHIC_URL`. `fake` is demo only and is refused when `NODE_ENV=production`. Unset: the Lesson and Decision capture kinds are off.                                                                                                                                                                                                                                                                                                      |
| `IP_INCIDENT_SUGGEST_AFTER_MINUTES`                    | no                                         | Whole minutes, 1 to 1440, default `15`. How long a critical alert in an alert group stays open before its Inbox item offers **Declare incident** (spec 066, `docs/incidents.md`). An invalid value refuses start-up.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `IP_INCIDENT_KNOWLEDGE_STORE`                          | no                                         | `akashic`, `fake` or `none`. Where a postmortem is filed. Unset: the store `IP_KNOWLEDGE_STORE` configures. `akashic` needs `IP_AKASHIC_URL`; `fake` is demo only and is refused when `NODE_ENV=production`; `none` keeps drafts in infra-plane. With no store, filing says why and the draft stays editable.                                                                                                                                                                                                                                                                                                                                    |
| `IP_CHANGE_REPOS`                                      | no                                         | Comma-separated `owner/name` pairs a runbook change may open a draft pull request against (spec 072). Needs `IP_GITHUB_TOKEN` with Contents and Pull requests write. Unset: the Runbook change kind is off. A malformed or repeated entry refuses start-up.                                                                                                                                                                                                                                                                                                                                                                                      |
| `IP_AGENT_PR_REPOS`                                    | no                                         | Comma-separated `owner/name` pairs an agent or an operator may open a draft fix pull request against with `forge_open_fix_pr` (spec 117, ADR-0073). Separate from `IP_CHANGE_REPOS`. Needs `IP_GITHUB_TOKEN` with Contents and Pull requests write. Unset: the tool refuses with `unsupported`. A malformed or repeated entry refuses start-up. An agent key may narrow the list with `prRepos` (`docs/agent-fix-pull-requests.md`).                                                                                                                                                                                                             |
| `IP_AGENT_PR_DAILY_MAX`                                | no                                         | Whole number, 0 to 1000, default `10`. Pull requests one agent key may open in a rolling 24 hours; `0` is no cap. Operators are not capped. An invalid value refuses start-up.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Set at least one of `IP_OIDC_OPERATOR_GROUP` and `IP_OIDC_OPERATOR_SUBJECTS`. Without one, the
server refuses to start. A configuration error names the variable and never prints the value.

## Cited Q&A

The Ask page and the `ask_question` MCP tool answer questions with citations to their sources.
Set `IP_LLM_KIND=openai`, `IP_LLM_URL` and `IP_LLM_MODEL` to turn on answers. `IP_LLM_URL` is the
API base, for example `https://llm.example.internal/v1`. The adapter appends `/chat/completions`.
Do not put `/chat/completions` in the URL: the server refuses to start. Put the gateway key
in `IP_LLM_API_KEY_FILE`. Set `IP_LLM_JUDGE_MODEL` to use a different model for citation checks.
Citation checks (level 3) judge a sentence with one citation against the whole claim. A sentence
with two or more citations is judged per citation as a shared claim: an excerpt that supports at
least one part of the claim and contradicts none of it is supported, so a sentence that cites one
reading per item is not flagged. An excerpt that supports no part of the claim is unsupported.
An empty judge reply, which a reasoning model gives when its thinking uses up
`IP_QA_JUDGE_MAX_TOKENS`, is retried once with a larger budget (1024, or four times the setting
when that is larger). A reply that still gives no verdict is not verified, and the server logs one
warning line per reply: `level-3 judge reply not understood: answer <id>, <handle>`, then `empty`
or the first 300 characters of the reply, JSON-escaped.
Set `IP_LLM_TOOL_CALLING=true` when the model supports function calling: it can then read live state
with the chat tool set before it answers, and each call is audited as made via the assistant.
Set `IP_AKASHIC_URL` and `IP_AKASHIC_TOKEN_FILE` to add Akashic as a source.
Set `IP_HISTORY_REPOS` and `IP_GITHUB_TOKEN_FILE` to add the commits and pull requests of those
repositories as the `history` source, so a "why is it configured like this?" answer cites the change
(token scopes and setup in `docs/history-source.md`).
Set `IP_KNOWLEDGE_STORE=akashic` to let the Capture menu on a conversation keep lessons and decisions in Akashic, and
`IP_CHANGE_REPOS` to let it open draft pull requests that change runbooks (setup, token write scopes and Undo in
`docs/knowledge-capture.md`).
Set `IP_AGENT_PR_REPOS` to let an agent key propose config, docs and re-pin fixes as draft pull requests (setup, token
scopes, forbidden paths and the daily cap in `docs/agent-fix-pull-requests.md`).
Set `IP_MCP_SOURCES_FILE` to add MCP search/fetch servers, such as your own notes, as sources; every configured one
is searched for every question, personal or not, and `personal` is a label (file format in `docs/mcp-sources.md`).

Each source call and each answer has a deadline. `IP_SOURCE_DEADLINE_MS` sets the source deadline.
A conversation stops accepting questions after `IP_QA_MAX_TURNS` turns.

The audit log records `qa.ask` as `succeeded` when the server accepts the turn. It does not wait
for the answer to finish. A model or source failure later in the turn shows on the turn, not in
that audit entry.

`IP_LLM_KIND=fake` and `IP_FAKE_SOURCE` are demo settings. The server refuses both when
`NODE_ENV=production`.

> **Warning: question text is kept in the audit log for good.** Every question is written to the
> hash-chained audit log with its text. The chain has no delete and no edit. Tell operators and
> agent owners. Do not ask questions that contain secrets or personal data.

## Backup proof

The Backups page shows, per VM and per declared service, the newest backup, whether it was
verified, and the age of its newest restore proof. Two sources feed it.

- **Hypervisor.** Backups that Proxmox holds, read through the API token. This source is always on.
- **Archive directory.** Set `IP_BACKUP_ARCHIVE_DIR` to a directory with one folder per service:
  `<dir>/<service>/<archive>`. Every regular file is an archive, except `*.sha256` files.
  Mount the directory read-only. The app never writes to it.

### Verification

For an archive, the app hashes the file with SHA-256 and compares it with the sidecar
`<archive>.sha256`. The sidecar holds one line: `<hex>  <archive file name>`.
A match is "verified". A mismatch is "failed verification". A missing or malformed sidecar is
"unverified". Each pass hashes at most `IP_BACKUP_VERIFY_BYTES` bytes. Archives left over show
"pending" until a later pass reaches them. A file changed in the last 60 seconds is skipped.

Hypervisor verification comes only from Proxmox Backup Server storages. Other storages
(directory, NFS) report no verification, so their backups show "unverified".

### Declared list

`IP_BACKUP_SUBJECTS_FILE` names a JSON file. Unknown keys are refused, and service names must be
unique.

```json
{
  "defaults": { "intervalHours": 24, "graceRatio": 0.5 },
  "services": [
    { "name": "db", "intervalHours": 24 },
    { "name": "cache", "notBackedUp": "Rebuilt from source" }
  ]
}
```

A folder name must equal a service name. A folder with no declared service is listed as
"undeclared" and is not a gap. A service with `notBackedUp` carries no "no backup" flag.

### Thresholds

- **Overdue:** the newest backup is older than `intervalHours` × (1 + `graceRatio`).
- **Size drop:** the newest backup is below half the median of up to 10 earlier backups. At least 3 earlier backups are needed.
- **Proof stale:** the newest passed proof is older than `IP_BACKUP_PROOF_MAX_AGE_DAYS` days.
- **Refresh:** the app reads the sources every `IP_BACKUP_REFRESH_SEC` seconds.

### Proxmox token privileges

Add these to the role in "Proxmox access".

| Privilege                                 | Path                                   | Use                                                   |
| ----------------------------------------- | -------------------------------------- | ----------------------------------------------------- |
| `Datastore.Audit`                         | `/storage/<storage>`                   | List backups on each backup storage.                  |
| `Sys.Audit`                               | `/nodes/<node>`                        | See failed backup tasks that the token did not start. |
| `VM.Backup` and `Datastore.AllocateSpace` | `/vms/<vmid>` and `/storage/<storage>` | Start a backup with "Back up now".                    |

Without `Sys.Audit`, the failed-run list shows only the tasks that the token started.

The app checks a backup plan before it asks for approval. It refuses the plan with a reason in these cases:

- **Missing right.** The token lacks `VM.Backup` on `/vms/<vmid>` or `Datastore.AllocateSpace` on `/storage/<storage>`. The reason names each missing privilege and path. An administrator must grant it in Proxmox. The app never grants a right.
- **Physical disk.** The VM has a disk on a device path, such as `/dev/disk/by-id/...`. The reason names the disk key. Set the option `backup=0` on that disk in Proxmox to exclude it, or remove the disk.
- **Not enough space.** The disks need up to more than the storage has free, less a reserve. The reserve is the smaller of 5% of the storage and 10 GiB. Free space on the storage, or choose another storage.

The app skips the space check when Proxmox reports no free space, when a disk has no readable size,
and for a Proxmox Backup Server storage. Disks with `media=cdrom`, `backup=0` or no volume do not count.

### Skipped disks

Proxmox refuses nothing about a disk on a device path, but the app does: a backup plan is refused
while a disk on a device path has no `backup=0` mark. The skip list names the disks you leave out
on purpose, and the reason.

- **File.** `IP_BACKUP_SKIP_FILE` names a JSON file. The root is an array. Each entry holds `vmid`, `disk` and `reason`. `disk` is a disk key such as `scsi1`. `reason` has 1 to 200 characters. Do not write a device path in it.
- **App.** Settings, "Skipped disks", adds an entry, changes a reason, disables a file entry or removes an app entry. The app cannot delete a file entry. Each entry shows its source, `file` or `app`.
- **Agents.** The tool `backup_skip_list` reads the list. Only an operator changes it.

A backup plan is refused when a listed disk exists on the VM and has no `backup=0` mark. The
reason shows the command to run as root on the Proxmox host. The token cannot set the mark.

```text
qm set <vmid> --<disk> "$(qm config <vmid> | sed -n 's/^<disk>: //p'),backup=0"
```

If the disk has a `backup` option that is true, the reason says to change that option and shows no
command. A listed disk that the VM lacks shows "not found" on the settings page and does not
refuse the plan. The plan page lists each included disk with its size and each skipped disk with
its reason. A disk marked in Proxmox and not on the list shows "marked in Proxmox, not on the list".

### Size warning

The plan page shows the estimated size of the backup and where the figure comes from.

- **Upper bound.** The sum of the sizes of the included disks.
- **Newest backup.** With a known size for the last successful backup, the estimate is the smaller of the two.
- **Neither known.** The plan shows no estimate and no warning.

An estimate above `IP_BACKUP_WARN_SIZE_GB` puts the warning `backup.too-big` on the plan. An
estimate equal to the limit raises none. The approval must name the warning. Check the box on the
plan page, then approve. Chat and the API refuse an approval that does not name it, with
`plan.warning-not-overridden`. A rejection needs no override. The approval record and the audit
entry hold the overridden code.

### Fleecing and bandwidth

With `IP_BACKUP_FLEECING_STORAGE` set, each backup the app starts sends
`fleecing=enabled=1,storage=<storage>` to Proxmox. Guest writes made during the backup go to that
storage first. The plan check also tests that the storage is active on the node and that the token
holds `Datastore.AllocateSpace` on `/storage/<storage>`. Grant that right in Proxmox.

The app never sends `bwlimit`. Proxmox accepts it only from a token with `Sys.Modify` on `/`.
Set `bwlimit` in `/etc/vzdump.conf` on the Proxmox host to cap backup bandwidth. A slow backup
storage can stall a running VM, because the VM must wait for old blocks to reach it. Fleecing
takes that wait off the VM when the fleecing storage is fast. A bandwidth limit does not remove it.

## Service catalog

`IP_CATALOG` and `IP_CATALOG_FILE` (table above) turn on the service pages and the coverage matrix.
The Akashic entry format, the file format, who can write and how each column is decided are in
[`service-catalog.md`](service-catalog.md).

## Desired vs actual

`IP_DESIRED_STATE_FILE` and `IP_DESIRED_STATE` (table above) turn on the Drift report. To read a
repository checkout with the `iac-dir` adapter, bind-mount the checkout read-only into the
container (for example `/srv/iac:/srv/iac:ro`) and give its container path as `root` in the sources
file. The format, every key per adapter, examples and verification are in
[`desired-state.md`](desired-state.md).

## Change timeline

The Timeline page and each VM or node Changes tab read the audit log and the backup state. They
need no setting of their own. If the backup state cannot be read, the page lists the source as
unreachable and shows the rest. The MCP tool `list_timeline` returns the same events to an agent
key.

## Safety snapshots

A change that can lose a VM's state is _risky_. Today that is a rollback. Before the steps of a
risky plan, infra-plane takes a safety snapshot of the VM: a snapshot named `ip-safety-` and eight
hex digits, without memory, with a description that names the plan. This holds whoever proposed
the plan and whoever applies it. A risky plan is refused when the hypervisor cannot take snapshots.

- **Where they show.** `list_snapshots` and the Snapshots tab mark a safety snapshot (`safety`),
  name the plan that took it (`planId`) and say whether it is past the keep rule (`pastKeepRule`).
  Snapshots you take yourself are never safety snapshots.
- **The keep rule.** A safety snapshot is past the rule when it is not among the newest
  `IP_SAFETY_SNAPSHOT_KEEP` safety snapshots of its VM, or when it is older than
  `IP_SAFETY_SNAPSHOT_MAX_AGE_DAYS`. The newest one is never past the rule.
- **Clean-up.** Nothing deletes a snapshot unseen. Add a schedule of the job kind
  `snapshots.propose-cleanup` ("Propose safety snapshot clean-up", on the Agents page). Each run
  proposes one `snapshot.delete` plan per VM, as the system actor, holding that VM's safety
  snapshots past the rule (at most 20 names; the next run takes the rest). It skips a VM that
  already has a snapshot delete plan pending, approved or applying. You approve each plan on the
  plan page; a snapshot delete is destructive, so it cannot be approved in chat or by an agent key.
- **Deleting by hand.** Plan `snapshot.delete` with `params.names` (1 to 20 snapshot names of one
  VM). The Proxmox token needs `VM.Snapshot`, which the role in "Proxmox access" already holds. A
  name that has gone by the time the plan is applied counts as drift and the plan is refused.

## Secrets

`deploy/compose.yaml` reads secrets from files. The default directory is `deploy/secrets`.
Set `IP_SECRETS_DIR` to use another directory. Keep this directory out of version control.
Run the commands below from the `deploy` directory.

1. Create the directory with `mkdir -m 700 secrets`.
2. Create `db_password` with `openssl rand -hex 24 > secrets/db_password`.
3. Create `database_url` with the same password:
   `printf 'postgres://infra_plane:%s@db:5432/infra_plane' "$(cat secrets/db_password)" > secrets/database_url`.
4. Create `session_secret` with `openssl rand -hex 32 > secrets/session_secret`.
5. Create `oidc_client_secret` from the value your identity provider shows.
6. Create `pve_token_secret` from the value Proxmox shows once.
7. Run `chmod 600 secrets/*`.

Three more secret files are optional. Create each only when you use its feature.

- Create `llm_api_key` from the gateway credential. Set `IP_LLM_API_KEY_FILE=/run/infra-plane/secrets/llm_api_key` in `deploy/.env`.
- Create `akashic_token` from the Akashic bearer token. Set `IP_AKASHIC_TOKEN_FILE=/run/infra-plane/secrets/akashic_token` in `deploy/.env`.
- Create `github_token` from a read-only GitHub token (scopes in `docs/history-source.md`). Set `IP_GITHUB_TOKEN_FILE=/run/infra-plane/secrets/github_token` in `deploy/.env`.

Compose mounts the secrets directory read-only at `/run/infra-plane/secrets`. Leave both variables unset to run without these files.

To run with `IP_HYPERVISOR=fake`, create `pve_token_secret` as an empty file. Compose still requires the file.

## Image channels

infra-plane publishes two image channels to the GitHub container registry. Set `IP_IMAGE` to pick one.

| Channel | Tags                                                   | Moves when                          | Stability                  |
| ------- | ------------------------------------------------------ | ----------------------------------- | -------------------------- |
| Release | `<major>.<minor>.<patch>`, `<major>.<minor>`, `latest` | A maintainer pushes a `v*` tag      | Stable. Use it by default. |
| Main    | `main`, `sha-<short commit>`                           | A merge changes code or build files | Unreleased code.           |

Pin a release tag for a stable host. Use `main` only when you accept unreleased code.
Use a `sha-` tag to pin one known build of `main`.
A merge that changes only `backlog/`, `docs/`, `specs/` or Markdown files publishes no image.
Not every merge commit has a `sha-` tag.

The server migrates its database at start-up. The migration has no downgrade.

1. Back up the database before every pull of `main`.
2. Verify the backup. See "Back up and restore".
3. If the server fails to start after a migration, restore the backup.
4. Do not roll back to an older image. An older image may not read the migrated database.

### Keep a host on `main` with a pull timer

A host can follow `main` with a scheduled job. The job runs on a timer.

1. The job compares the running image digest with the registry's `main` digest.
2. If the digests differ, the job backs up the database.
3. The job pulls the new image.
4. The job recreates the app together with any container that shares its network namespace.
5. The job waits until both containers are healthy.

Every merge that publishes an image therefore reaches that host without a manual step.
Merging to `main` is deploying to that host.
A new feature that needs an `IP_*` setting stays absent on that host until you add the setting there.

### Check an anonymous pull

1. Run `docker logout ghcr.io`.
2. Run `docker pull ghcr.io/<owner>/infra-plane:main`.
3. If the pull fails with an authorization error, the package is still private.
4. Ask the package owner to set the package visibility to public.

## Start

1. Copy `deploy/.env.example` to `deploy/.env`.
2. Fill in the non-secret values.
3. Set `IP_IMAGE` to a release image, for example `ghcr.io/<owner>/infra-plane:<version>`. Use `:main` only as "Image channels" describes.
4. Run `docker compose -f deploy/compose.yaml up -d`.
5. Check `docker compose -f deploy/compose.yaml ps`. Both services must show `healthy`.

### Health and readiness

The container health check calls `/healthz`. It reports the record store and the hypervisor.

`/readyz` reports the model gateway and Akashic. Call it from a monitor, not from the container
health check. It needs no sign-in. It probes the gateway with `GET <IP_LLM_URL>/models` and Akashic
with `list_repos`. Each probe has a 2 second deadline. The server caches the result for 30 seconds.

The body is `{"ready": true, "checks": {"gateway": "ok", "akashic": "ok"}}`. Each check is `ok`,
`unreachable`, `unauthorized` or `not-configured`. `unauthorized` means the dependency refused the
credential. A check that is `not-configured` does not count against readiness. The status is `200`
when every configured check is `ok`, and `503` otherwise. The body holds no URL, host or key.

The app listens on `127.0.0.1:8080` by default. Put a reverse proxy with TLS in front of it.
Set `IP_PUBLIC_URL` to the address the proxy serves. Set `IP_BIND` to publish on another address.

## OIDC provider

infra-plane uses the authorization-code flow with PKCE. It stores no passwords.

### Generic steps

1. Create a confidential client. The client must use a client secret.
2. Set the redirect URI to `<IP_PUBLIC_URL>/auth/callback`.
3. Allow the scopes `openid`, `profile`, `email` and `groups`.
4. Create a group for operators, for example `infra-plane-operators`.
5. Add each operator to the group.
6. Make the provider put the group names in the ID token claim named by `IP_OIDC_GROUPS_CLAIM`.
7. Set `IP_OIDC_OPERATOR_GROUP` to the group name.
8. Set `IP_OIDC_ISSUER` to the exact issuer URL in the provider's discovery document.

Anyone who signs in and is not an operator is refused. The audit log records the refusal.

### Provider notes

- **Pocket ID.** Create an OIDC client. Add the redirect URI. Restrict the client to the
  operator user group. The `groups` claim carries the group names.
- **Authelia.** Add a client under `identity_providers.oidc.clients`. Set
  `authorization_policy` to a policy that requires the operator group. Define a claims policy
  that adds `groups`, and attach it to the client. Use `client_secret` in its hashed form.
- **Authentik.** Create an OAuth2/OpenID provider and an application. Use a confidential
  client. Keep the default `groups` scope mapping. Bind the operator group to the application.
- **Keycloak.** Create a client with client authentication on and the standard flow on. Add a
  mapper of type Group Membership. Set the claim name to the value of `IP_OIDC_GROUPS_CLAIM`.
  Turn off "Full group path", or write the group name with its leading slash.

## Proxmox access

infra-plane needs a role with the five privileges below, and an API token with privilege
separation. The names are placeholders.

1. Create the role on a Proxmox node:
   `pveum role add InfraPlane --privs "VM.Audit VM.PowerMgmt VM.Snapshot VM.Snapshot.Rollback Sys.Audit"`.
2. Create a user: `pveum user add infra-plane@pve`.
3. Grant the user the role: `pveum acl modify / --users infra-plane@pve --roles InfraPlane`.
4. Create the token with privilege separation on:
   `pveum user token add infra-plane@pve compose --privsep 1`.
5. Copy the secret that the command prints. Proxmox shows it once.
6. Grant the token the role: `pveum acl modify / --tokens 'infra-plane@pve!compose' --roles InfraPlane`.
7. Set `IP_PVE_TOKEN_ID` to `infra-plane@pve!compose`.

To limit infra-plane to some VMs, grant the role on `/vms/<vmid>` or on a pool instead of `/`.
Keep `Sys.Audit` on `/`. infra-plane needs it to read task logs, and for the node reads below.

Reads added by spec 106 (all read only, covered by `Sys.Audit` and `VM.Audit` above):
`GET /cluster/resources` (current load of every node and VM, for a health source of kind
`hypervisor`), `GET /nodes/<node>/status` (node allocation) and
`GET /nodes/<node>/rrddata?timeframe=&cf=AVERAGE` (node history). See `docs/health-sources.md`,
"Hypervisor".

### TLS

Choose one setting for the Proxmox certificate.

- **Private CA (preferred).** Mount the CA certificate in PEM form into the app container.
  Set `IP_PVE_CA_FILE` to its path inside the container.
- **No verification.** Set `IP_PVE_INSECURE_TLS=true`. Use it only on a network you trust.
  It exposes the API token to anyone who can intercept the connection.

## Connect an MCP client

Agents use per-agent keys. A key can read and propose. It cannot approve.

1. Sign in to the UI as an operator.
2. Open the agent keys page.
3. Create a key and name it after the agent.
4. Copy the key. The UI shows it once.
5. Configure the MCP client with the Streamable HTTP endpoint `<IP_PUBLIC_URL>/mcp`.
6. Send the header `Authorization: Bearer <key>`.

To test a key from a shell, run `IP_AGENT_KEY=<key> pnpm demo:mcp whoami`. Set `IP_URL` when the
server is not at `http://localhost:8080`. The `--key <key>` form also works. pnpm prints the
command line, so it shows the key on screen.

Revoke a key on the same page. A revoked key stops working at once.

## Upgrade

1. Read the release notes. They say when a release changes the schema.
2. Back up the database (see below).
3. Set `IP_IMAGE` to the new version. On the `main` channel, keep `:main`.
4. Run `docker compose -f deploy/compose.yaml pull`.
5. Run `docker compose -f deploy/compose.yaml up -d`.

On the `main` channel, repeat these steps for every pull. Never skip the backup.

The server migrates the database before it accepts requests. A failed migration stops start-up.
A downgrade needs a database restore, not an older image.

## Back up and restore

Every record lives in the `records` table. Plans, approvals, sessions, agent keys and the audit
chain share it.

1. Back up with
   `docker compose -f deploy/compose.yaml exec -T db pg_dump -U infra_plane infra_plane > backup.sql`.
2. Store the file where infra-plane cannot write to it.
3. To restore, stop the app: `docker compose -f deploy/compose.yaml stop app`.
4. Drop and recreate the database, or start from an empty volume.
5. Load the dump:
   `docker compose -f deploy/compose.yaml exec -T db psql -U infra_plane infra_plane < backup.sql`.
6. Start the app: `docker compose -f deploy/compose.yaml start app`.
7. Run the audit integrity check in the UI. A restored chain must report "chain intact".

A restore returns the database to the dump. Plans created after the dump disappear. Sessions
and agent keys created after the dump stop working.

## Live adapter tests

Three test files run against real services. Each runs only when its variables are set. Leave them
unset in CI.

| Variable                                                                                  | Test file                                       | Meaning                                                             |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------- |
| `IP_TEST_LLM_URL`, `IP_TEST_LLM_MODEL`                                                    | `packages/llm-openai/test/openai.test.ts`       | Gateway API base and model. Both are required.                      |
| `IP_TEST_LLM_API_KEY`                                                                     | `packages/llm-openai/test/openai.test.ts`       | Gateway credential. Optional.                                       |
| `IP_TEST_AKASHIC_URL`                                                                     | `packages/source-akashic/test/akashic.test.ts`  | Akashic MCP endpoint. Required.                                     |
| `IP_TEST_AKASHIC_TOKEN`, `IP_TEST_AKASHIC_QUERY`                                          | `packages/source-akashic/test/akashic.test.ts`  | Bearer token and search query (default `backup`). Both optional.    |
| `IP_TEST_PVE_URL`, `IP_TEST_PVE_TOKEN_ID`, `IP_TEST_PVE_TOKEN_SECRET`, `IP_TEST_PVE_VMID` | `packages/hypervisor-proxmox/test/live.test.ts` | Proxmox endpoint, API token and the test VM. All four are required. |
| `IP_TEST_PVE_NODE`, `IP_TEST_PVE_CA_FILE`, `IP_TEST_PVE_INSECURE_TLS`                     | `packages/hypervisor-proxmox/test/live.test.ts` | Node name, CA file, and `true` to skip TLS checks. All optional.    |

Warning: the Proxmox test reboots `IP_TEST_PVE_VMID`, snapshots it and rolls back. Use a spare VM.

## Demo helpers

These commands support the walk-throughs in `specs/001-vm-lifecycle/quickstart.md` and
`specs/007-cited-qa/quickstart.md`.

- `pnpm demo:qa bump-version <item>` advances a document of the fake source, for example
  `runbook`. `pnpm demo:qa slow|down|up docs` degrades or restores the fake source. The command
  calls `IP_FAKE_SOURCE_CONTROL_URL` (default `http://localhost:9501`).
- `pnpm demo:mcp --key <key> <tool> '<json>'` calls an MCP tool.
- `pnpm demo:tamper` edits one audit record in the demo database. It needs the superuser URL in
  `DATABASE_URL`. The default is the demo stack's URL.
- `pnpm demo:fake stop|start <vm name>` changes a fake VM out of band. It calls the control
  port of the fake hypervisor (`IP_FAKE_CONTROL_URL`, default `http://localhost:9500`). The demo
  stack sets `IP_FAKE_CONTROL_PORT=9500`.

## Secret inventory

`IP_SECRETS_FILE` and `IP_SECRETS` (table above) turn on the Secrets page. Mount the secrets file
read-only into the container. The `stack-refs` adapter needs `IP_DESIRED_STATE_FILE`; the
`vaultwarden` adapter needs a `bw serve` reachable from the container only (loopback or a private
network). Nothing in the file is a secret. The format, every key per adapter, mapping and rotation
rules, examples and verification are in [`secrets.md`](secrets.md).

## Deploy a stack

`IP_DEPLOY_FILE` and `IP_DEPLOY` (table above) turn on the stack Deploy action. A deploy and a
rollback are plans through the approval gate: only the operator approves and applies, and the plan
shows a compose diff, a check-mode preview and the exact command line first. Mount the deploy file
read-only into the container; a runner that executes a command needs that tool inside the
container. Nothing in the file is a secret. The format, every key per runner, examples and
verification are in [`deploy-runners.md`](deploy-runners.md).

## Scheduled drift checks

`IP_IAC_FILE` and `IP_IAC` (table above) add infrastructure workspaces to the **Drift check** job
kind of the scheduler, and list the stacks that opt in to reconcile by configuration. A check only
reads: it never applies IaC (apply exists only for provisioning and other approved plans, behind
`terraform.apply` in the file), and reconcile only creates a deploy plan that an operator approves
and applies. A workspace's tool (`terraform` or `tofu`) and its directories must be reachable from
the container; its credentials arrive as environment variables named by `env` in the file, filled
from your secret store, never written in the file. The format, every key per adapter, examples and
verification are in [`iac-runners.md`](iac-runners.md); the schedule, reconcile and the checks'
results are in [`drift-checks.md`](drift-checks.md).

## Provisioning VMs

The IaC file's `profiles` list and its `terraform` object (`apply`, `planTtlSec`, `planDir`) turn
on **New VM**. It needs: the workspace's `root` to be a git checkout kept current (the apply is
refused with `iac.behind` otherwise; see
[`iac-runners.md`](iac-runners.md#keeping-the-checkout-current)); the profile's repository in
`IP_CHANGE_REPOS` with forge credentials as for the other change proposals; the tool and a
writable `planDir` inside the container; and the **vm-proposals.read** schedule (added on
**Agents**) so merged proposals are noticed. The demo compose file also sets
`IP_PROVISIONING_CONTROL_PORT=9510` (loopback only). Format, every key and the verification order
are in [`provisioning.md`](provisioning.md).

## Proxy routes and DNS records

`IP_NETWORK_FILE` and `IP_NETWORK` (table above) turn on the Routes and DNS records tabs. A sync is
a plan through the approval gate: only the operator approves and applies, and the plan shows a diff
of the route files or a table of the records first. Mount the network file and the repository
checkout that holds the declarations read-only into the container. A `traefik-file` proxy needs its
managed directory mounted read-write (local transport) or a host-access entry (ssh transport), and
Traefik must already watch that directory with its file provider. A Pi-hole needs an app password
in an environment variable or a mounted file. Nothing in the network file is a secret. The format,
every key per adapter, examples and verification are in [`proxy-routes.md`](proxy-routes.md) and
[`dns-records.md`](dns-records.md).
