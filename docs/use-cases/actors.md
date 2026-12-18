# Actors

An actor is anyone or anything that starts a scene or answers in one. The demo stack gives each
person actor a sign-in, so a test can play them.

## People

| Actor                  | Who, in the homelab                                    | May do                                                                             | Demo sign-in                                                  |
| ---------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Owner**              | Runs the lab and the app.                              | Everything, including Settings, agent keys and role bindings.                      | `operator@example.internal` (default)                         |
| **Operator**           | Someone trusted to change things, over all or a scope. | Read, record, change, propose, approve, apply and reject plans within their scope. | (the owner also plays this)                                   |
| **Scoped operator**    | An operator over part of the estate only.              | As Operator, only on their scope; sees only what the scope covers.                 | `media@example.internal` (operator on the shop stack)         |
| **Viewer**             | Someone who may look and not touch.                    | Read only. Sees a Settings page that says owners manage it.                        | `viewer@example.internal`                                     |
| **Household member**   | Someone who lives with the lab.                        | The household status page only. Every other address sends them back to `/status`.  | `household@example.internal` (binding `fake-household`)       |
| **Signed-out visitor** | Anyone on the network without a session.               | Sees the Sign in card. Nothing else.                                               | (a fresh browser); `outsider@example.internal` has no binding |
| **Deployer**           | The owner, deploying.                                  | Writes the realm manifest, environment and secrets; runs Compose and Ansible.      | (shell, not the app)                                          |

A person can hold several bindings. The **second-person rule** (ADR-0100) stops the proposer of a
destructive plan approving it while another eligible approver exists; with nobody else, the
proposer self-approves and the plan says so.

## Agents and models

| Actor         | What it is                                                                                      | Limits                                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Assistant** | The in-app language model behind the panel, Ask and the command bar's "Ask".                    | Reads and proposes. Never approves or applies. Cites what it used. Tools by effect class.                                |
| **Agent**     | An outside agent (Paperclip, OpenClaw, Hermes, or the demo's scripted one) on an agent runtime. | Reaches infra-plane through MCP with an **agent key**. Reads, proposes plans, opens draft pull requests. Never approves. |
| **Agent key** | The credential an agent holds: a tier, servers, repositories.                                   | Never approves a plan, never opens Settings, never captures knowledge.                                                   |
| **Judge**     | The model in the `judge` role that checks citations.                                            | Rules on claims only.                                                                                                    |
| **Guard**     | Screening adapters (`heuristic`, `http-classifier`, `llm-judge`, `fake`).                       | Adds friction only: flags, blocks, taints a turn. Never grants a permission.                                             |

## The app's own jobs

| Actor                 | What it does                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------- |
| **Scheduler**         | Runs schedules: source checks, digests, drift checks, drill proposals, retrospectives.   |
| **Collectors**        | Read sources on their own cadence: backups, health, hygiene, expiry, storage, discovery. |
| **Detectors**         | Watch for what stays quiet: heartbeats, idle workloads, learned baselines.               |
| **Retrospective**     | Reads the audit log weekly and files proposals; nothing accepted on its own.             |
| **Reaper**            | Closes sandboxes left open.                                                              |
| **Credential broker** | Mints a short-lived credential for one apply and revokes it afterwards.                  |
| **Sandbox**           | A throwaway place where a plan's check runs with no credentials and no network.          |

## Outside systems

| Actor                     | Port it fills                           | Demo stand-in                             | Production                  |
| ------------------------- | --------------------------------------- | ----------------------------------------- | --------------------------- |
| **Identity provider**     | Sign-in (OIDC)                          | fake issuer (no form)                     | Authelia                    |
| **Hypervisor**            | Nodes, VMs, snapshots, backups, console | fake hypervisor (control 9500)            | Proxmox VE                  |
| **Runtime relay**         | Stacks, containers, logs on a host      | fake runtime hosts (control 9502)         | socket-proxy relay per VM   |
| **Monitor**               | Health checks, alerts in                | fake checks, sender `demo`                | Gatus, Beszel               |
| **Notifier**              | Push to a phone                         | fake notifier                             | Gotify                      |
| **Log store**             | Logs                                    | fake store (control 9506)                 | Loki or VictoriaLogs        |
| **NAS**                   | Volumes, shares, capacity               | fake storage (control 9504, 9505)         | Synology                    |
| **Forge**                 | Pull requests, history                  | fake forge (control 9510)                 | GitHub                      |
| **Knowledge sources**     | Documents the assistant cites           | scripted source (control 9501), demo wiki | Akashic, wikis, MCP sources |
| **Secret manager**        | Secret names and ages                   | fake secrets                              | Vaultwarden                 |
| **DNS server / proxy**    | Records, routes                         | fake (spec 074)                           | Pi-hole, Traefik            |
| **IaC runner**            | Declared state, provisioning            | fake workspaces                           | Terraform / OpenTofu        |
| **Registry / update bot** | Image updates                           | fake source                               | registry, Renovate          |
| **MCP upstream**          | Tools behind the gateway                | `demo` upstream (control 9508)            | internal MCP servers        |
| **Expiry sources**        | Certificates, domains, VPN keys         | fake (control 9507)                       | TLS, RDAP, Tailscale        |
| **Discovery sources**     | Unknown devices                         | fake (control 9511)                       | Pi-hole DHCP, nmap, NetBox  |
| **Audit collector**       | Receives spans                          | fake exporter                             | an OpenTelemetry collector  |

## Demo world (what the script relies on)

- **Nodes:** `node-a`, `node-b`.
- **VMs:** 9001 `demo-web` (running), 9002 `demo-db` (running, failed backup verification),
  9003 `demo-ci` (running, memory-starved, GPU passed through), 9004 `demo-off` (stopped, linked
  clone). Hidden: 9100 template, 9101 LXC.
- **Runtime hosts:** `docker-example-01` (stacks `shop`, `proxy`, `scratch-tool`),
  `docker-example-02` (stack `metrics`).
- **Services:** `shop` ("The family shop"), `proxy` ("Web gateway"), `dns` ("Network names"),
  `scratch`, `db` (declares a service drill).
- **Fakes worth knowing:** the `proxy` deploy fails after its first event; one image update of
  each size; one overdue secret; a wiki certificate with a renewal entry; three unknown devices;
  a critical alert group that suggests an incident after one minute.
