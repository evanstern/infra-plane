# infra-plane

A self-hosted, web-based management plane for small infrastructure: homelabs and small
self-hosted estates.

infra-plane puts one operator-facing UI, API and MCP server over the systems you already run.
It covers hypervisors and VMs, container deployments, logs and monitoring, and a knowledge
layer that answers questions with citations back to the original sources.

**Status:** slice 1 (VM inventory and lifecycle actions), slice 2 (cited Q&A) slice 3 (backup proof) the workload runtime (spec 044), unified health (spec 045) and service pages with the coverage matrix (spec 046) are built. Decisions live in
[`docs/adr/`](docs/adr/); work is tracked on a [Backlog.md](https://github.com/MrLesk/Backlog.md)
board in `backlog/`.

## What slice 1 does

- **Inventory.** Lists the VMs and nodes of a Proxmox host, live, in the UI and over MCP.
- **Gated actions.** Start, shutdown, reboot, snapshot and rollback each go through
  plan, operator approval and apply. An agent can propose a change. Only a signed-in
  operator can approve it.
- **Audit.** Every call, refusal and outcome goes into a hash-chained audit log. An integrity
  check finds any edited entry.
- **Sign-in.** Operators sign in through any OIDC provider. Agents use revocable keys.

## What slice 2 does

- **Cited answers.** Ask a question in the UI or over MCP. The answer streams sentence by
  sentence, and each claim carries a citation chip.
- **Sources queried in place.** The live hypervisor source and, when configured, Akashic are
  asked at question time. Nothing is copied into an index.
- **Checked citations.** Every citation must name a supplied source, and every quote must
  appear in it. A model judge then checks that the source supports the claim. A chip is
  _checking_, _supported_, _unsupported_, _not verified_ or _stale_.
- **Honest gaps.** When no source supports an answer, it abstains and lists the sources it
  searched. A slow or unreachable source is named.
- **Review.** Every turn is kept as an answer record. The Conversations page replays them with
  each citation's final state. Questions are audited with their text.

## What slice 3 does

- **Backup state.** The Backups page lists every VM and declared service with its newest
  backup, size trend and verification state. Flagged subjects sort first.
- **Coverage gaps.** Flags name a missing, overdue, failed-verification or unproven backup.
  Undeclared folders and orphaned VM backups are listed, not counted as gaps.
- **Restore proof.** An operator records a restore test against a backup. The page shows the
  proof's age and flags a proof that has gone stale.
- **Back up now.** A VM page can propose a `vm.backup` plan. It goes through the same plan,
  approval and apply path as other writes.
- **Agents and Q&A.** `list_backups` returns the same state over MCP. The live backup state is
  a Q&A source.

Configuration is in [`docs/deploy.md`](docs/deploy.md), section "Backup proof". The walk-through
is [`specs/030-backup-proof/quickstart.md`](specs/030-backup-proof/quickstart.md).

## What the workload runtime does

- **Stacks on VMs.** Each container host's stacks, workloads, volumes and networks are read
  through a read-limited relay and shown under the VM they run on. A host with no VM sits in a
  Hosts group. A stopped or unhealthy workload flags its stack, VM, node and the estate.
- **Logs.** The Logs tab shows the last lines of one workload, searches the last 5,000 lines,
  and follows new lines until stopped.
- **Gated actions.** Restart and Stop a workload go through the same plan, approval and apply
  path as VM actions. An image that changed between approval and apply is refused as drift.
- **Agents and Q&A.** `list_runtime_hosts`, `get_stack` and `get_workload_logs` answer over MCP;
  an agent can propose a restart or stop, and only an operator can approve it.
- **Absent when unconfigured.** Without a hosts file the feature has no routes, tools or tree
  level. The relay and the hosts file are described in
  [`docs/runtime-relay.md`](docs/runtime-relay.md); the decision is
  [ADR-0026](docs/adr/0026-workload-runtime-port.md). The walk-through is
  [`specs/044-workload-runtime/quickstart.md`](specs/044-workload-runtime/quickstart.md).

## What unified health does

- **One view.** The Health report (`/estate/reports/health`) lists every check by entity, worst
  first, with the Check states up, down, flapping and silent. Each node, VM and stack page has a
  Health tab with that entity's checks, its host's CPU, memory and disk, and its findings.
- **Checks that need attention.** Checks that never run (silent), never fail or cannot be placed
  on an entity are listed with the reason in one sentence. A host over 80% or 90% disk use and a
  workload with no log size cap are findings too.
- **Down and silent reach the Inbox.** A down check is an item under "Cannot wait", a silent one
  under "This week".
- **Read-only, runtime-neutral.** Gatus (checks) and Beszel (metrics) are the first adapters of
  two ports; infra-plane never writes to a monitor. The sources file and thresholds are in
  [`docs/health-sources.md`](docs/health-sources.md); the decision is
  [ADR-0027](docs/adr/0027-health-source-ports.md). The walk-through is
  [`specs/045-unified-health/quickstart.md`](specs/045-unified-health/quickstart.md).

## What the log store adds

- **One place to search.** The Logs report (`/estate/reports/logs`) queries a central log store
  that the operator deploys (Loki first, VictoriaLogs second): entity, terms, level and window,
  a count chart, the lines, and the store's native query shown beside the fields. The query is in
  the address, so the assistant's log block opens the same query.
- **Questions in words, shown before they run.** A question drafts the fields; nothing is read
  from the store until you press Run.
- **New since yesterday.** Patterns that appeared in the last 24 hours, and patterns that rose
  tenfold, each with an example line and a link that queries it.
- **Read-only.** infra-plane reads the store and never writes to it. The deployment file, label
  mapping and a sample collector setup are in [`docs/logs.md`](docs/logs.md); the decision is
  [ADR-0033](docs/adr/0033-log-query-port.md).
## What storage health does

- **Shares, mounts and capacity in one place.** A Shares group in the estate tree, a page per
  share (instance, volume, use, quota, the hosts that mount it, a capacity chart with the forecast
  as a dashed line) and a Storage report of every share, volume and VM disk.
- **A stale mount is a down check.** Declared client mounts are probed (SSH, read-only); a mount
  that does not answer is down on the share's and the VM's Health tabs and in the Health report. A
  host that cannot be reached is silent, never up.
- **Remount goes through the gate.** "Remount" makes a plan with a preview; approved, it runs one
  narrow `sudo` command on the client host and probes again. Agents may propose it, never approve.
- **"Will fill" reaches the Inbox.** A least-squares line over 30 days of samples (infra-plane
  keeps its own history) gives a fill date; a share filling within 90 days is an item under "This
  week" with the chart as its evidence.
- **Several NASes, any vendor.** Instances come from a deployment file; Synology (read-only) is the
  first adapter of the Storage port, SSH the first of the mount-probe port. The file format, the
  Synology account, the SSH probe and the remount script are in
  [`docs/storage.md`](docs/storage.md); the decision is
  [ADR-0032](docs/adr/0032-storage-and-mount-probe-ports.md). The walk-through is
  [`specs/060-storage-health/quickstart.md`](specs/060-storage-health/quickstart.md).

## Alerts and silent-failure detectors

- **Alerts in, pushes out.** Monitors post alerts (a generic format or Alertmanager's webhook) to
  a token-protected endpoint. infra-plane groups them per entity, shows each group in the Inbox
  and pushes it through a notifier (Gotify first). A down check joins the group of its entity.
- **Silence is a failure too.** Heartbeat, activity and freshness detectors turn a job that
  stopped checking in, a workload that went idle or a backup that stopped running into a down
  check, an Inbox item and a push.
- **Configured in a file.** The file format, how to point a sender or Gotify at it, and the demo
  are in [`docs/alerts.md`](docs/alerts.md); the decision is
  [ADR-0030](docs/adr/0030-alert-intake-and-notifier-ports.md). The walk-through is
  [`specs/059-alerts-and-detectors/quickstart.md`](specs/059-alerts-and-detectors/quickstart.md).

## What service pages and coverage do

- **Every service has a page.** At `/estate/services/<name>`: purpose, where it runs, the backup
  row, the checks that cover it, its documents and recent changes. Tabs show only when they have
  content: Backups, Health, Changes, Logs and Docs. Services sit under their stack in the estate
  tree.
- **A matrix of what is not covered.** Estate lists every service against Needs you, Monitored,
  Backed up, Restore-tested, Documented, Image-pinned and Log-capped. Each cell is one icon with
  its label in the tooltip and links to the tab that explains it. On a narrow screen it is a list
  of each service's gaps.
- **Edit the facts.** "Edit facts" and "Add a service" write the catalog: an audited record write
  that an operator makes with the version it saw. A stale save is refused and shows the stored
  entry. There is no delete.
- **Explain this.** A service, stack or VM page offers "Explain <name>", which asks the assistant
  with that entity as context.
- **Where the facts live.** Behind a catalog port: Akashic (read and write) or a file. Setup and
  the Akashic entry format are in [`docs/service-catalog.md`](docs/service-catalog.md); the
  decision is [ADR-0028](docs/adr/0028-service-catalog-port.md). The walk-through is
  [`specs/046-entity-pages-coverage/quickstart.md`](specs/046-entity-pages-coverage/quickstart.md).

## What the household status page does

- **One page for people who are not operators.** `/status`, in a minimal screen with no top bar,
  lists the services an operator marked: each Working, Slow, Not working or Unknown, with the
  operator's own note or an open incident's title as the reason, and nothing internal. A person
  signs in the same way and holds the `household` role. Setup, the four words and what is never
  shown are in [`docs/household-status.md`](docs/household-status.md); the decision is
  [ADR-0126](docs/adr/0126-household-status-page.md).

## What the dependency map does

- **A blast radius on every plan.** The plan page and the chat plan block list what a change takes
  with it: the runtime host on a VM, its stacks and workloads, the services placed there and the
  services that declared they depend on one of those. A snapshot or backup says "No downtime
  expected". The list is stored with the plan, so what was approved is what was shown.
- **A Dependencies tab.** A stack or service with at least one link has a tab with what it needs
  and what needs it, each row tagged Discovered or Declared.
- **The map.** `/estate/map` draws nodes, VMs, runtime hosts, stacks and services in columns;
  select one to highlight what goes with it. Below 700 px it becomes the selected entity's list.
- **Declare what no port can see.** "Depends on" rows on a service's edit form write the catalog.
- **Choose the sources.** `IP_DEPENDENCY_SOURCES` picks `hypervisor`, `runtime` and `catalog`;
  the default is every source that is configured. Agents ask through `get_dependencies` and
  `get_blast_radius`. Setup, one section per source: [`docs/dependencies.md`](docs/dependencies.md).
  The walk-through is
  [`specs/055-dependency-map/quickstart.md`](specs/055-dependency-map/quickstart.md).
- **Documents on the map.** The map's Documents mode puts one entity in focus with the documents
  about it and its neighbours; a document says what it is about in its front matter. See
  [`docs/knowledge-graph.md`](docs/knowledge-graph.md).
## Desired vs actual

- **Where the estate has walked away from its repository.** The Drift report
  (`/estate/reports/drift`) lists each stack with a Declared, On host (when a source reads the
  host's disk) and Running pill, worst first; a row expands to its findings (running but declared
  nowhere, declared but not running, an image that differs, a unit that is extra or missing, a
  different host). A stack's Changes tab shows the declared and running image per unit, and a
  service's Docs tab lists catalog facts that live state contradicts.
- **Inbox and assistant.** A drifted stack is one `drift.detected` Inbox item under This week.
  "Is anything drifted?" in Ask calls `get_drift`.
- **Flexible sources, read only.** Sources are chosen in a sources file (`IP_DESIRED_STATE_FILE`):
  `iac-dir` reads Compose files from a repository checkout through path patterns such as
  `services/{host}/{stack}/compose.yaml`, `catalog` reads declared placement from the service
  catalog, and `fake` is the demo. Every key, a copy-paste example and how to verify each adapter
  is in [`docs/desired-state.md`](docs/desired-state.md), written so an AI setup flow can follow it.
  The walk-through is
  [`specs/056-desired-vs-actual/quickstart.md`](specs/056-desired-vs-actual/quickstart.md).

## Secret inventory

- **Names, never values.** The Secrets page (`/secrets`, in the user menu) lists the secrets your
  stacks use by name only: where each is referenced, its entry in your secrets manager (folder,
  created and revised times), its age, its rotation rule and a state, worst first: overdue, due,
  unmanaged, unknown, no rule, fresh. A value written in a Compose file is flagged as a finding.
  No page, API or tool can show a secret's value; asking the assistant for one is refused.
- **Stacks and Inbox.** A stack or service page with secrets has a Secrets tab. An overdue secret
  is one `secret.rotation-overdue` Inbox item under When you can, whose action opens the rule's
  runbook. "Which secrets are overdue?" in Ask calls `list_secrets`.
- **Flexible sources, read only.** Sources are chosen in a secrets file (`IP_SECRETS_FILE`):
  `stack-refs` reads secret names from your Compose files through the desired-state sources,
  `vaultwarden` reads entry names and times through `bw serve`, and `fake` is the demo. Mapping and
  rotation rules, every key, a copy-paste example and how to verify each adapter are in
  [`docs/secrets.md`](docs/secrets.md), written so an AI setup flow can follow it. The walk-through
  is [`specs/057-secret-inventory/quickstart.md`](specs/057-secret-inventory/quickstart.md).

## Deploy a stack

- **Through the gate, never around it.** A stack page has a Deploy action that plans a deploy of
  the declared revision. The plan shows the revision pair, a compose diff, a check-mode preview
  and the exact command line. Agents can propose it; only the operator approves and applies. The
  Changes tab keeps a deploy history, and each earlier revision offers a rollback, which is also a
  plan. A failed deploy is one `deploy.failed` Inbox item with the last redacted runner events.
- **Flexible runners.** Runners are chosen in a deploy file (`IP_DEPLOY_FILE`): `ansible`,
  `compose` and `script` run your own tool without a shell, and `fake` is the demo. Every key, a
  copy-paste example and how to verify each runner are in
  [`docs/deploy-runners.md`](docs/deploy-runners.md), written so an AI setup flow can follow it.
  The walk-through is [`specs/058-deploy-stack/quickstart.md`](specs/058-deploy-stack/quickstart.md).

## Scheduled drift checks

- **Drift found without anyone running anything.** A "Drift check" schedule on Agents compares each
  stack's declaration with its host and what runs, asks each stack's deploy runner for its
  check-mode diff at the last deployed revision, and asks each configured IaC workspace for a
  refresh-only plan. The Drift report shows **Last checked** with a link to the run, a Config column
  and an **Infrastructure** section; the Inbox holds one `drift.detected` item per drifted stack
  (naming its evidence) and one `iac.drifted` item per drifted workspace.
- **Reads, never applies.** A check stores names only: resource addresses, actions and attribute
  names, never a value. A check never applies; credentials reach the tool as
  environment variables you name, and their values are redacted.
- **Opt-in reconcile, through the gate.** For a stack you opt in (the `reconcile` list of the IaC
  file, or the Reconcile switch on the stack page, which wins), a check that finds stack or config
  drift proposes one deploy plan to the declared revision. It waits in the Inbox, shows "via
  drift.check", and only an operator approves and applies it. One open plan per stack.
- **Flexible runners.** IaC workspaces are chosen in an IaC file (`IP_IAC_FILE`): the `terraform`
  adapter runs `terraform` or `tofu`. Every key, a copy-paste example and how to verify are in
  [`docs/iac-runners.md`](docs/iac-runners.md) and [`docs/drift-checks.md`](docs/drift-checks.md),
  written so an AI setup flow can follow them. The walk-through is
  [`specs/073-scheduled-drift/quickstart.md`](specs/073-scheduled-drift/quickstart.md).

## Provision a VM through IaC

A person fills a form (**New VM** on a node page); infra-plane renders a new file from your template,
shows the rendered file, the cloud-init and what your IaC tool would do (a speculative plan), and,
once the operator confirms a card, opens a **draft pull request** on the forge. People review and
merge it there: infra-plane never merges. After the merge, the proposal's Inbox item offers
**Plan apply**; the operator approves the saved plan, and only then is it applied, exactly as
planned. Profiles (the form's fields and the template) live in the IaC file's `profiles` list, and
the apply capability is the `terraform` object of the same file. Every key, a copy-paste example and
how to verify (preview only first; one apply needs the operator's go-ahead) are in
[`docs/provisioning.md`](docs/provisioning.md) and [`docs/iac-runners.md`](docs/iac-runners.md),
written so an AI setup flow can follow them. The demo (`IP_IAC=fake`) runs the whole walk against
fakes: [`specs/076-provision-via-iac/quickstart.md`](specs/076-provision-via-iac/quickstart.md).

## Proxy routes and DNS records

- **From the repository, through the gate.** Reverse-proxy routes and DNS records are declared in
  a file in git. The proxy's service page has a Routes tab and the DNS server's page a DNS records
  tab, each listing every row as in sync, changed, missing or extra (and unmanaged records, which
  are never touched). Plan sync shows a per-file diff or a record table and the blast radius.
  Agents can propose it; only the operator approves and applies it. Each sync is a Timeline event,
  and a proxy or DNS server that has drifted from the repository is one `network.out-of-sync`
  Inbox item.
- **Flexible adapters.** Instances are chosen in a network file (`IP_NETWORK_FILE`): Traefik file
  provider (local or over SFTP) and Pi-hole v6, with a fake of each for the demo. Every key, a
  copy-paste example and how to verify each adapter are in
  [`docs/proxy-routes.md`](docs/proxy-routes.md) and [`docs/dns-records.md`](docs/dns-records.md),
  written so an AI setup flow can follow them. The walk-through is
  [`specs/074-routes-and-dns/quickstart.md`](specs/074-routes-and-dns/quickstart.md).

## Image updates

- **An update inbox for the images you run.** Pending image updates are listed on the Updates
  page and on each stack's page, with a type (major, minor, patch), a link to the release notes
  and a short model-written summary that is labelled with the model and shows breaking changes
  and security fixes first. Release notes are untrusted text: they are shown as text, never
  followed. An update that needs a decision is one `image.update` Inbox item, and a new one is a
  Timeline event.
- **Open the bump pull request through the gate.** "Open bump PR" shows the exact edit as a diff
  on a confirm card; only the operator confirms, and the pull request is opened against the
  repository, never merged by the system.
- **Flexible adapters.** Sources are chosen in a file (`IP_IMAGE_UPDATES_FILE`): Renovate pull
  requests, a container registry, and a fake for the demo. Every key, a copy-paste example and
  how to verify each adapter are in [`docs/image-updates.md`](docs/image-updates.md), written so
  an AI setup flow can follow them. The walk-through is
  [`specs/075-image-updates/quickstart.md`](specs/075-image-updates/quickstart.md).

## Change timeline

- **One list of changes.** The Timeline page shows plans proposed, approved and applied, backup
  runs and restore proofs in one list, newest first. Each row links to its record.
- **Filters in the address.** Time window, entity, kind and actor are in the URL, so a filtered
  view can be shared and Back works. "Load older" pages through the rest.
- **Changes tab.** A VM or node page has a Changes tab with that entity's events.
- **Agents.** `list_timeline` returns the same events over MCP. A source that cannot be read is
  named; the rest still show.

The walk-through is
[`specs/043-unified-timeline/quickstart.md`](specs/043-unified-timeline/quickstart.md).

## Quickstart

Try it with the fake hypervisor and fake OIDC issuer. Docker is the only requirement.

```bash
docker compose -f deploy/compose.demo.yaml up --build
```

Open <http://localhost:8080>. The walk-throughs are in
[`specs/001-vm-lifecycle/quickstart.md`](specs/001-vm-lifecycle/quickstart.md) and
[`specs/007-cited-qa/quickstart.md`](specs/007-cited-qa/quickstart.md). The demo answers questions
with a scripted model and document source.
To run it for real, follow [`docs/deploy.md`](docs/deploy.md).

## Architecture decisions

Each decision is an ADR in [`docs/adr/`](docs/adr/). The layer map for the agent platform is in
[`docs/architecture/agent-platform-layers.md`](docs/architecture/agent-platform-layers.md).

The ones that shape slices 1 and 2:

- [ADR-0005](docs/adr/0005-ports-and-adapters.md): ports and adapters
- [ADR-0006](docs/adr/0006-llm-provider-port.md): LLM provider port
- [ADR-0007](docs/adr/0007-query-sources-in-place.md): query sources in place
- [ADR-0009](docs/adr/0009-gate-writes-at-the-tool.md): gate writes at the tool
- [ADR-0010](docs/adr/0010-citation-strategy.md): citation strategy
- [ADR-0011](docs/adr/0011-record-ownership.md): record ownership
- [ADR-0012](docs/adr/0012-typescript-stack.md): TypeScript stack
- [ADR-0013](docs/adr/0013-oidc-sign-in.md): OIDC sign-in and agent keys
- [ADR-0014](docs/adr/0014-container-deployment.md): container image and Compose files
- [ADR-0015](docs/adr/0015-context-source-port-versions.md): context-source port with capabilities, deadlines and current versions
- [ADR-0016](docs/adr/0016-main-branch-image-channel.md): image channel that follows `main`

## Design principles

- **Ports and adapters everywhere.** Context engines, LLM providers, agent runtimes and
  infrastructure back ends all plug in through ports this project defines. Nothing is a hard
  dependency on one vendor or one tool.
- **Query sources in place.** The knowledge layer does not copy content into its own index;
  it queries each source where the content lives and cites it back there.
- **Gate writes at the tool.** Every write action is plan → operator approval → apply,
  enforced by infra-plane's own tools, whichever agent or client calls them.
- **Vertical slices.** Features land one at a time, each done in full, write actions included.
- **No personal data in this repository.** Site-specific values live in deployment
  configuration and in the knowledge sources that feed the system, never in the code.

## Data checks

CI blocks secrets and site-specific or personal data (ADR-0002):

- **secrets:** [gitleaks](https://github.com/gitleaks/gitleaks) scans the full history.
- **deny-list:** `scripts/check-denylist.sh` matches tracked files and PR commit messages
  against a private pattern list held in the `DATA_SCAN_DENYLIST` repository secret. The list
  is never committed. Locally, the script reads `~/.config/infra-plane/denylist`.

Both checks print only locations, never matched values. Run them before pushing:

```bash
bash scripts/check-denylist.sh
```

## VM console and resources

The VM page has a Resources tab and an operator-only console. Setup of the console user, the
media-server list and disk growth: [docs/console.md](docs/console.md).

## Development

`pnpm dev` builds the workspace, then runs the server with Vite in middleware mode: the UI
hot-reloads (HMR on port 24678) and loaders get the same load context as in production.
Restart it after editing server code. The dev server supports `IP_HYPERVISOR=fake` only.

A minimal dev environment, with the fake OIDC issuer and an in-memory record store:

```bash
pnpm install && pnpm typecheck   # builds packages/*/dist, which the issuer CLI runs from
IP_FAKE_ISSUER_CLIENT_ID=dev IP_FAKE_ISSUER_CLIENT_SECRET=dev-secret \
  IP_FAKE_ISSUER_REDIRECT_URI=http://localhost:8080/auth/callback \
  node packages/identity-fake/dist/cli.js &
export IP_PUBLIC_URL=http://localhost:8080 IP_DATABASE_URL=postgres://unused
export IP_SESSION_SECRET=dev-session-secret-0123456789abcdef
export IP_OIDC_ISSUER=http://127.0.0.1:9000 IP_OIDC_CLIENT_ID=dev IP_OIDC_CLIENT_SECRET=dev-secret
export IP_OIDC_OPERATOR_GROUP=infra-plane-operators IP_OIDC_ALLOW_INSECURE_HTTP=true
export IP_HYPERVISOR=fake
export IP_RUNTIME=fake   # optional: demo workload-runtime hosts (stacks, logs, restart plans)
export IP_HEALTH=fake    # optional: demo check and metrics sources (the Health report)
export IP_MEDIA=fake     # optional: a demo media server on the GPU VM (transcodes on its Resources tab)
export IP_LOGS=fake      # optional: demo log store (the Logs report); needs IP_LLM_KIND=fake to draft
export IP_MCP_UPSTREAMS=fake   # optional: demo MCP server behind the auth gateway (/mcp/gateway/demo)
export IP_AGENT_RUNTIME=fake   # optional: a scripted demo agent; or paperclip / openclaw (docs/agent-runtimes.md)
export IP_STORAGE=fake   # optional: demo NAS instances, mounts and capacity history (Shares, Storage report)
export IP_HOUSEKEEPING=fake   # optional: demo hypervisor housekeeping (node Overview panel, update-list refresh plan)
export IP_DESIRED_STATE=fake   # optional: demo declarations (the Drift report; needs IP_RUNTIME=fake)
export IP_DEPLOY=fake    # optional: demo deploy runners (the stack Deploy action; needs IP_DESIRED_STATE=fake)
export IP_IAC=fake       # optional: demo IaC workspaces (scheduled drift checks; add a Drift check schedule on Agents)
export IP_NETWORK=fake   # optional: demo proxy and DNS server (the Routes and DNS records tabs; needs IP_CATALOG=fake)
export IP_IMAGE_UPDATES=fake   # optional: demo image updates (the Updates page; needs IP_CATALOG=fake)
IP_DEV_STORE=memory pnpm dev
```

Sign in as `operator@example.internal`. Leave out `IP_DEV_STORE=memory` to use PostgreSQL at
`IP_DATABASE_URL` instead (the dev server migrates it on start).

Tests: `pnpm test` runs the unit suites through Turborepo. How to pin a clock in a test without
leaving a time bomb, and how to run the suite with the clock shifted, is in
[`docs/testing.md`](docs/testing.md).

## License

[MIT](LICENSE).
