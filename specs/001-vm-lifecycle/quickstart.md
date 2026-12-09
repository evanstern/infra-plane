# Quickstart: validate slice 1 end to end

This guide proves the slice works. It uses only the fake hypervisor and the fake OIDC issuer, so
it needs no real infrastructure. Contracts: [hypervisor](contracts/hypervisor-port.md),
[record store](contracts/record-store-port.md), [identity](contracts/identity-port.md),
[agent tools](contracts/agent-tools.md). States: [data model](data-model.md).

## Prerequisites

- Node 26 and pnpm 12 (versions pinned in `package.json` `engines` and `packageManager`).
- Docker with Compose, for PostgreSQL and the image check.

## 1. Automated checks

Run every check from the repository root:

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm check
```

`pnpm check` runs lint, type-check, the dependency-boundary check, unit tests, the three port
contract suites (fake and real adapters, PostgreSQL through Testcontainers), the gate's refusal
matrix (SC-004) and the audit tamper test (SC-005).

Expected: every suite passes.

## 2. Run the stack in demo mode

```bash
docker compose -f deploy/compose.demo.yaml up --build
```

Demo mode starts infra-plane, PostgreSQL, the fake OIDC issuer and the fake hypervisor (two
nodes, four VMs in mixed states: `demo-web` 9001, `demo-db` 9002, `demo-ci` 9003,
`demo-off` 9004). Open `http://localhost:8080`.

## 3. Walk the user stories

1. **Sign in.** Open `http://localhost:8080` and select "Sign in". The fake issuer has no
   login form: it signs in the user that `DEMO_USER` names, by default
   `operator@example.internal`. Expected: the inventory shows two nodes and four VMs within
   3 seconds (SC-001).
2. **Refused user.** Sign out. Restart the issuer as the viewer:
   `DEMO_USER=viewer@example.internal docker compose -f deploy/compose.demo.yaml up -d fake-issuer`.
   Sign in again. Expected: access is refused, and the audit log shows the refusal. Restart the
   issuer without `DEMO_USER` to continue as the operator. (The e2e walk does not cover this step.)
3. **Outside change.** Run `pnpm demo:fake stop demo-db`. Expected: the inventory shows `demo-db`
   stopped within 15 seconds, without a reload (SC-002).
4. **Agent key.** As the operator, create an agent key named `demo-agent`. Copy it once.
5. **Agent plans a reboot.** Run
   `IP_AGENT_KEY=<key> pnpm demo:mcp plan_change '{"action":"vm.reboot","vmid":9001}'`.
   Pass the key in the environment: pnpm echoes `--key` on screen.
   Expected: a pending plan id. Then run `apply_change` with that id. Expected: refused, "not
   approved".
6. **Approve and apply.** Approve the plan in the UI, then run `apply_change` again. Expected:
   the task log streams in the UI, the outcome is `succeeded`, and a second `apply_change` is
   refused.
7. **Drift.** Plan two reboots of `demo-web` (vmid 9001), approve both, apply the first, then
   apply the second. Expected: the second is refused as invalid (drift). The automated suite
   also applies both at the same instant and expects exactly one to run.
8. **Snapshot and rollback.** Plan, approve and apply `snapshot.create` named `before-test`.
   Then plan `snapshot.rollback` to `before-test`. Expected: the approval screen shows two
   steps, the destructive warning and the raw action. After apply, a safety snapshot named
   `ip-safety-<8 random hex>` exists (SC-006).
9. **Audit.** Filter the audit log to `demo-web`. Expected: every call above appears with actor
   and outcome. Run the integrity check. Expected: "chain intact".
10. **Tamper.** Run `pnpm demo:tamper` (edits one audit row directly in PostgreSQL), then the
    integrity check again. Expected: it reports the first broken entry.

## 4. Image check

```bash
docker build -t infra-plane:local .
```

Expected: the image builds, runs as a non-root user, and `/healthz` answers in the demo stack.

## 5. Real hypervisor (optional, operator only)

Set `IP_TEST_PVE_URL`, `IP_TEST_PVE_TOKEN_ID`, `IP_TEST_PVE_TOKEN_SECRET` and
`IP_TEST_PVE_VMID` (a disposable VM) in your shell, never in the repository, then run:

```bash
pnpm --filter @infra-plane/hypervisor-proxmox test:live
```

Expected: the Proxmox adapter passes the hypervisor contract suite against the real host.
