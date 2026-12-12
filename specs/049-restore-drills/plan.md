# Implementation Plan: Restore drills

**Spec**: [spec.md](spec.md). Task TASK-40, spec 049. Branch `claude/project-thread-moenit`.

## Technical context

- TypeScript monorepo (Turborepo, pnpm). Core in `packages/core`, contracts (zod) in
  `packages/contracts`, web in `apps/web` (React Router 8 SSR, shadcn/ui, Tailwind), server
  in `apps/server` (Hono).
- Patterns to follow:
  - Ports and fakes: `packages/core/src/ports/host-facts.ts`, `packages/host-fake`.
  - Proxmox client and fixtures: `packages/hypervisor-proxmox` (`client.ts`, `backups.ts`,
    `actions.ts`).
  - Action family: `packages/core/src/app/gate-family.ts`, `gate-workload.ts`. The gate's
    apply loop is in `gate.ts` (around line 684).
  - Job kind: `packages/core/src/app/scheduler/jobs/sources-check.ts` and the hygiene job.
  - Inbox kinds: `packages/core/src/app/inbox/kinds/*`, plus the web evidence bodies.
  - Restore proof domain: `packages/core/src/domain/restore-proof.ts` (the `ProofAuthor`
    union is reserved for this change).
  - Config: the same place `IP_HYGIENE` and `IP_HYGIENE_HOSTS_FILE` are parsed and wired.

## Design notes

1. **Port** `packages/core/src/ports/drill-target.ts`: `DrillTargetPort`, `DrillTarget {id,
   label}`, `DrillCheck` (`boot` | `agent` | `file {path, sha256?}`), `DrillCheckResult
   {check, status: passed|failed|not-run, detail}`, and `DrillCapabilities`. Export it from
   the ports index.
2. **Always-run steps.** `PlanStep` kinds for the family are `drill.restore`, `drill.start`,
   `drill.check`, `drill.record` and `drill.teardown`. The gate's apply loop gains one rule:
   after a step does not succeed, the remaining steps are skipped, except a step whose kind
   the family names in `alwaysRun` (a new optional `ActionFamily` field). Those steps still
   run. The VM and workload families do not set it, so their behaviour is unchanged. Startup
   recovery treats an always-run step the same way.
3. **Family** `packages/core/src/app/gate-drill.ts`, which owns `drill.run` and
   `drill.cleanup`.
   - At plan time it reads the backups through the backup service, picks the backup, freezes
     the checks from the declarations, and checks the pool has a free id. Prechecks refuse a
     subject without a backup that the adapter can restore.
   - The target id is chosen by `prepare` at apply time and written into the step message.
     Later steps read it from the restore step.
   - `drill.check` stores the results in its step message (JSON, bounded).
   - `drill.record` writes the proof through the restore-proof service with the author
     `{kind: "drill", planId}`.
4. **Proof author** union gains `{kind: "drill"; planId: string}`. The readers (web proof list,
   contracts schema, API) accept it.
5. **Job** `drill.propose` (record) in `scheduler/jobs/drill-propose.ts`. It needs the backup
   service, the gate (planChange as the system actor), the declarations and the plan list. It
   is registered only when drills are configured.
6. **Inbox**: `drill.leftover` (group now), from failed tear-down steps of recent drill plans
   and `listLeftovers()`. The `backup.unproven` action gains "Plan a drill" when the subject
   is a VM and drills are configured.
7. **Operations**: `list_drills` (read). Update the MCP golden and `plan_change`'s
   description.
8. **Web**: a Drills section on `estate.vms.$vmid.backups.tsx` (component under
   `components/backups/`); "by drill" on the proof list; the leftover evidence body; the
   empty and not-configured states.
9. **Config and wiring**: `IP_DRILL`, `IP_DRILL_VMID_RANGE`, `IP_DRILL_NODE`,
   `IP_DRILL_STORAGE` and `IP_DRILLS_FILE`. `deploy/compose.demo.yaml` sets `IP_DRILL: fake`.
10. **Docs**: an ADR (next free number at 0040 or later; check main first),
    `docs/restore-drills.md`, and the configuration reference.

## Constitution and project rules

- Public repo: no host names, addresses or names in fixtures. Use `example.internal`, and VM
  ids from the fake inventory.
- No live hypervisor writes in tests or by the implementer.
- Never hand-edit `backlog/`.
