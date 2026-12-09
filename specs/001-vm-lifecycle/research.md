# Research: VM inventory and lifecycle actions

Package versions were checked with `npm view` on 2026-12-09. Node release lines were checked
against the Node.js release schedule on the same day. Proxmox VE facts come from the official
API viewer (`pve-docs/api-viewer/apidoc.js`, PVE 9.3) and the admin guide. A few facts come from
Proxmox's own source code; those are marked [src].

## R1 — Runtime and language

- **Decision:** Node 26 (Active LTS since 2026-10-28, end of life 2029-04-30), TypeScript 7.0,
  pnpm 12 workspace (ADR-0012).
- **Why:** it is the newest LTS line, with the longest support window. Fit checked:
  `@react-router/dev` 8.5 accepts TypeScript `^7` and Node `>=22.22`; `@hono/node-server` 2
  peers on Hono `^5`; Kysely needs Node `>=22`; the MCP server package needs Node `>=20`. The operator chose
  TypeScript end to end (2026-12-09).
- **Alternatives:** Node 24 (Maintenance LTS since 2026-10-20, shorter window). Go, which was
  rejected by the operator decision.

## R2 — Proxmox VE API

All Proxmox facts below apply to PVE 9.3.

- **Authentication:**
  - Header: `Authorization: PVEAPIToken=USER@REALM!TOKENID=SECRET`. API tokens need no CSRF
    ticket.
  - Privilege separation is on by default. The token needs its own ACLs, and its effective
    rights are the intersection of the user's and the token's.
- **Privileges for this slice:**
  - Read: `VM.Audit` on `/vms`.
  - Read task logs: `Sys.Audit` on `/nodes`. Covers tasks the token did not start itself.
  - Power: `VM.PowerMgmt`.
  - Snapshot create: `VM.Snapshot`.
  - Rollback: `VM.Snapshot` or `VM.Snapshot.Rollback`.
  - Built-in roles do not fit: `PVEVMUser` lacks snapshots, and `PVEVMAdmin` is broader than
    needed. The deployment guide therefore tells operators to create a custom role holding
    `VM.Audit VM.PowerMgmt VM.Snapshot VM.Snapshot.Rollback Sys.Audit`.
- **Inventory:**
  - VMs come from `GET /cluster/resources?type=vm`. Each entry carries `type`, `vmid`,
    `name`, `node`, `status`, `cpu`, `maxcpu`, `mem`, `maxmem`, `disk`, `maxdisk`, `uptime`,
    `template` and `lock`. Nodes come from `GET /nodes`.
  - Entries are filtered to what the token's `VM.Audit` can see.
  - **For QEMU, `disk` is always 0 [src]**, so the adapter reports `disk.used = null` and
    `disk.max = maxdisk`. The UI shows disk size only.
  - Filter to `type = qemu` and `template = 0` (spec: QEMU only, templates excluded).
- **Drift:** `GET /nodes/{node}/qemu/{vmid}/config` returns `digest`, a SHA-1 of the config
  file. The adapter exposes it as `configDigest` (capability `configDigest = true`). `lock` (for
  example `backup`, `snapshot`, `rollback`) is part of the fingerprint. A non-empty `lock`
  makes `precheck` refuse every action as busy.
- **Actions:**
  - Start, shutdown and reboot are `POST …/status/start`, `…/status/shutdown` and
    `…/status/reboot`. Each returns a UPID.
  - `shutdown` takes `forceStop`, which defaults to 0. The adapter always sends `forceStop=0`
    (FR-015).
- **Snapshots:**
  - Listing: `GET …/snapshot` returns `name`, `snaptime`, `description`, `vmstate` and `parent`.
    The adapter drops the `current` pseudo-entry.
  - Create: `POST …/snapshot` with `snapname`, `description` and `vmstate`.
  - Rollback: `POST …/snapshot/{name}/rollback`, which takes `start` (default 0). The adapter
    sends `start=0`. Note: a snapshot taken with memory state resumes running on rollback
    whatever `start` says. The plan shows this as the expected result.
  - Name rule: `[a-z][a-z0-9_-]+`, case-insensitive, at most 40 characters.
- **Per-target support (precheck):**
  - Snapshot support depends on the storage. It works on ZFS, LVM-thin, Ceph RBD, ZFS over
    iSCSI and BTRFS. On directory, NFS and CIFS storage it works only with qcow2 images. Since
    PVE 9, LVM can also snapshot, through volume chains.
  - Precheck: `GET …/qemu/{vmid}/feature?feature=snapshot` returns `hasFeature`.
  - Memory-state snapshots are refused for VMs configured with `amd-sev`, `intel-tdx` or
    `virtiofs` [src]. The adapter reads the config and refuses `includeMemory` when one is
    present. PCI passthrough is not on that list.
- **Tasks:**
  - `GET /nodes/{node}/tasks/{upid}/status` returns `status` (`running` or `stopped`) and
    `exitstatus`.
  - `exitstatus` of `OK` or `WARNINGS: N` means success; any other value is the error message.
  - `GET …/tasks/{upid}/log?start=N` returns lines `{n, t}`. `n` is 1-based, and `start=N`
    skips N lines, so the adapter tails by sending the last `n` it saw. An empty log returns a
    single `no content` line, which the adapter drops.
- **Alternatives:** a third-party Proxmox client library. Rejected: the slice needs about 12
  endpoints, and a thin `fetch` client keeps the adapter auditable and dependency-free.

## R3 — Scope: QEMU only

- **Decision:** the inventory and actions cover QEMU VMs only. Containers (`type = lxc`) and
  templates are filtered out by the adapter.
- **Why:** the spec names VMs. Container actions use different endpoints and rules, and belong
  to a later slice.

## R4 — Write gate mechanics

- **Fingerprint:** `status`, `node`, `name` and `lock`, plus `configDigest`, plus
  infra-plane's per-target counter. For rollback it also records that the target snapshot
  exists. See [data-model.md](data-model.md).
  - **Why the counter:** with two approved reboot plans, the VM is running again after the
    first one applies. The second plan's visible fingerprint still matches. The counter is
    bumped on every apply, so the second plan fails the check, as the spec's edge case requires.
- **Claim once:** one transaction holding two compare-and-sets. The plan moves from
  `approved` to `applying`, and the target counter moves from the plan's recorded value to the
  next value. Exactly one of two concurrent applies wins, whether they are the same plan
  (FR-012) or two plans on the same VM.
- **Long-running applies:** graceful shutdowns, memory snapshots and rollbacks can take minutes,
  longer than many MCP clients wait for one tool call. Apply therefore runs on the server,
  independent of the request. `apply_change` waits at most `waitSec` and then returns
  `applying`; the agent polls `get_plan`.
- **Restart:** a plan found in `applying` at start-up gets outcome `unknown` and is never
  retried.
- **Expiry:** checked on every read and every transition. The default plan lifetime is 15 min.
- **Alternatives:**
  - A status-only drift check: fails the two-reboots case.
  - Using Proxmox's config `digest` alone: a power action does not change the config.
  - A lock held across apply: a crash would leave the lock stuck. The `applying` state plus
    the restart rule replaces it.

## R5 — Audit chain

- **Decision:** append under a single-writer lock (a PostgreSQL advisory lock inside the
  append transaction). `seq` has no gaps. `hash` is SHA-256 over canonical JSON (keys sorted,
  RFC 8785 style) of the entry fields plus `prevHash`. Verification walks `seq` order and
  reports the first break.
- **Why:** tamper evidence that does not depend on the store (ADR-0011). Serial appends keep
  the chain linear.
- **Alternatives:** Merkle trees (Crosby & Wallach). Their efficient proofs are not needed at
  homelab scale, so they are deferred.

## R6 — MCP server

- **Decision:** `@modelcontextprotocol/server` 2.5, with `WebStandardStreamableHTTPServerTransport`
  mounted on Hono at `/mcp`.
  - The transport takes a Web `Request` and returns a `Response`, so no Node adapter is needed.
  - Agent keys are checked before the transport, with the SDK's `requireBearerAuth` pattern.
    `authInfo` carries the key id into every tool handler for audit.
- **Why:** this is the official SDK's current major line. Version 1.x
  (`@modelcontextprotocol/sdk`) is the previous single package.
- **Client fit:** MCP clients that support Streamable HTTP with a static header (for example
  `claude mcp add --transport http … --header "Authorization: Bearer …"`) can connect without
  OAuth. OAuth for MCP is deferred: agent keys meet ADR-0013.

## R7 — UI and its bridge to Hono

The operator's other TypeScript app already solved this, so its findings are carried over.

- **Decision:** React Router 8 in framework mode, with server-side rendering.
- **Bridge:** `apps/web/server.ts` wraps React Router's `createRequestHandler`. Hono calls it
  with `c.req.raw` and returns the `Response` unchanged, so no adapter package is needed.
- **Load context:** the server passes a plain object typed in the core. The web bundle builds
  the router's context provider, so the context key and every loader live in one module graph.
- **Identity:** resolved server-side on every request in the root loader. There is no
  client-side identity cache.
- **Live views:**
  - Inventory changes stream as server-sent events from `/api/inventory/events`.
  - Task logs stream as server-sent events from `/api/plans/:id/log`.
  - These routes use a `clientLoader`, so the event streams open only in the browser.
- **Development:** Vite runs in middleware mode inside the Hono process, so loaders get the
  same load context they get in production.
- **Styling:** Tailwind 4 and shadcn/ui, with components added as needed.
- **Why server-sent events:** traffic is one-way, from the server to the browser. Server-sent
  events pass through ordinary reverse proxies and reconnect on their own. WebSockets are not
  needed.
- **Alternative:** polling. Rejected because it gives a worse view of a running task.

## R8 — Inventory refresh

- **Decision:** the server polls `GET /cluster/resources` every 5 s while any client is
  subscribed, and every 60 s otherwise. It holds the last good read with `confirmedAt` and
  pushes a diff to subscribers. After 3 failed polls, or 20 s without a good read, the
  inventory is marked stale (FR-006).
- **Why:** Proxmox has no push API for resource changes. A 5 s poll meets the 15 s target
  (SC-002) with margin, and one shared poll serves every client.

## R9 — Sign-in

- **Decision:** `openid-client` 6, authorization-code flow with PKCE (ADR-0013).
  - Sessions are server-side rows. The cookie holds a random id; the store keeps its hash.
  - Cookie attributes: `HttpOnly`, `Secure`, `SameSite=Lax`.
  - Lifetime 12 h, idle timeout 1 h.
- **Operator rule:** a group claim (`IP_OIDC_OPERATOR_GROUP`, claim name configurable, default
  `groups`), or a subject allow-list (`IP_OIDC_OPERATOR_SUBJECTS`). infra-plane refuses to start
  when neither is set.
- **Fake issuer:** `packages/identity-fake` runs a minimal OIDC provider with fixed test users,
  for tests and the demo stack. It is built on the `oidc-provider` package, or as a small
  hand-written discovery, JWKS and token endpoint if that package proves heavy. This is decided
  in implementation and recorded in the PR.
- **CSRF:** state-changing `/api` calls need a per-session token in a header, plus an `Origin`
  check.

## R10 — Persistence

- **Decision:** PostgreSQL 18 (the current major is 19, released 2026-11-19; 18 is chosen for a
  year of field use, and the image tag is a deployment setting). The built-in record store uses Kysely (typed query builder) over
  `pg`. Migrations are versioned SQL files, run at start-up (ADR-0014).
- **Why Kysely:** typed queries without an ORM's model layer. The port, not an ORM, defines the
  records.
- **Alternatives:** Drizzle, which overlaps the port's role with its schema-as-model layer, and
  raw `pg`, which has no types.

## R11 — Testing

- **Unit and contract suites:** Vitest 5. Each contract suite is a function in `packages/core/test/contract/`
  that takes an adapter factory. Every adapter package calls it.
- **PostgreSQL:** Testcontainers (`@testcontainers/postgresql`) in CI.
- **Proxmox:**
  - In CI: recorded HTTP fixtures built from the API schema. They use placeholder node names
    and RFC 5737 addresses.
  - Live: an opt-in run against a real host, reading `IP_TEST_PVE_*` environment variables.
    It never runs in public CI.
- **Gate refusal matrix (SC-004):** a table-driven test over every plan state, crossed with
  actor and drift condition.
- **End to end:** Playwright walks the quickstart against `compose.demo.yaml`.
- **Boundaries:** `scripts/check-boundaries.mjs` fails when `packages/core` declares or imports
  a vendor SDK or an adapter package.

## Agent context update

Spec Kit's agent-context script is not installed in `.specify/scripts/bash/`, so this step was
skipped. The project's agent files hold no stack section to update.
