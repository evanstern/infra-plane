# infra-plane

A self-hosted, web-based management plane for small infrastructure: homelabs and small
self-hosted estates.

infra-plane puts one operator-facing UI, API and MCP server over the systems you already run.
It covers hypervisors and VMs, container deployments, logs and monitoring, and a knowledge
layer that answers questions with citations back to the original sources.

**Status:** slice 1 (VM inventory and lifecycle actions) is built. Decisions live in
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

## Quickstart

Try it with the fake hypervisor and fake OIDC issuer. Docker is the only requirement.

```bash
docker compose -f deploy/compose.demo.yaml up --build
```

Open <http://localhost:8080>. The walk-through is in
[`specs/001-vm-lifecycle/quickstart.md`](specs/001-vm-lifecycle/quickstart.md).
To run it for real, follow [`docs/deploy.md`](docs/deploy.md).

## Architecture decisions

Each decision is an ADR in [`docs/adr/`](docs/adr/). The ones that shape slice 1:

- [ADR-0005](docs/adr/0005-ports-and-adapters.md): ports and adapters
- [ADR-0009](docs/adr/0009-gate-writes-at-the-tool.md): gate writes at the tool
- [ADR-0011](docs/adr/0011-record-ownership.md): record ownership
- [ADR-0012](docs/adr/0012-typescript-stack.md): TypeScript stack
- [ADR-0013](docs/adr/0013-oidc-sign-in.md): OIDC sign-in and agent keys
- [ADR-0014](docs/adr/0014-container-deployment.md): container image and Compose files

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
IP_DEV_STORE=memory pnpm dev
```

Sign in as `operator@example.internal`. Leave out `IP_DEV_STORE=memory` to use PostgreSQL at
`IP_DATABASE_URL` instead (the dev server migrates it on start).

## License

[MIT](LICENSE).
