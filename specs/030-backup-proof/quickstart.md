# Quickstart: verify backup proof locally (spec 030)

Run every command from the worktree root. The demo stack needs no real hypervisor and no real
archive directory.

## 1. Gates

```bash
pnpm check
```

Expect: lint, boundaries, tokens, typecheck and tests pass. The backup-source contract suite runs
for `backup-archive` and `backup-hypervisor`; the hypervisor suite runs its backup cases.

## 2. Demo stack

```bash
docker compose -f deploy/compose.demo.yaml up -d --build --wait
```

The demo mounts `deploy/demo/backups/` read-only and a declared list with three services. One
archive has a mismatched sidecar, one has none, and one declared service has no folder. The fake
hypervisor seeds VM backups, one failed verification and one orphaned backup.

## 3. Backup state (US1, US2)

1. Sign in at `http://localhost:8080` and open **Backups**.
2. Confirm flagged subjects sort first: "no backup" for the service without a folder, then
   "failed verification" for the mismatched archive.
3. Confirm the archive with no sidecar shows verification "unverified". It is not a flag of its
   own (FR-015); the row is flagged only "unproven".
4. Confirm the undeclared folder and the orphaned VM backup are listed and not counted as gaps.
5. Make the hypervisor's backup listing fail:
   `curl -X POST http://localhost:9500/backups/unreachable`.
6. Confirm, after the next refresh, that the page names the unreachable source and marks VM
   rows stale. Restore it with `curl -X DELETE http://localhost:9500/backups/unreachable`.

## 4. Restore proof (US3)

1. Open a service subject and record a passed proof against its newest backup.
2. Confirm the row shows "proven" with age 0 days.
3. Confirm the audit page shows `backups.record_proof` with your identity.

## 5. Back up now (US4)

1. Open a VM subject and select **Back up now**.
2. Approve the plan. Confirm the task log streams and the plan ends `applied`.
3. Return to **Backups** and confirm the VM's newest backup is the new one, without a reload.
4. Propose a second backup while one runs. Confirm the refusal.

## 6. Agent tools and Q&A (US1, US5)

```bash
IP_URL=http://localhost:8080 IP_AGENT_KEY=<key> pnpm demo:mcp list_backups
```

Expect the same subjects as the page. Then ask on the Ask screen: "When was db last backed up,
and was it ever restored?" Expect a citation to the live backup state.

## 7. E2E

```bash
pnpm exec playwright test e2e/backups.spec.ts
```

Run it in light and in dark, as for other UI PRs. Then tear the stack down:

```bash
docker compose -f deploy/compose.demo.yaml down -v
```
