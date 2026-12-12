# Implementation Plan: Snapshot delete and the risky-action snapshot guard

**Spec**: [spec.md](spec.md). Task TASK-64, spec 050. Branch `claude/project-thread-moenit`.

## Where things are

- **Port**: `packages/core/src/ports/hypervisor.ts` (`HypervisorCapabilities.snapshots`,
  `HypervisorAction`, `precheck`).
- **Adapters**:
  - `packages/hypervisor-proxmox/src/snapshots.ts`, `actions.ts`, plus `client.ts`, which
    already has `delete` (added by TASK-40);
  - `packages/hypervisor-fake`;
  - the contract suite under `packages/core/test/contract/`.
- **Gate**: the VM family in `packages/core/src/app/gate.ts`. The `snapshot.rollback` case
  (around line 394) builds the safety step. Move that into one guard function, applied in
  `planChange` from `RISKY_ACTIONS` (a new `packages/core/src/domain/risk.ts`), after the
  family returns its steps. The guard covers every family, so a future workload or drill kind
  can declare risk too. Only VM targets can take a snapshot today: a risky non-VM action is
  refused at plan time until one exists.
- **Contracts**: `packages/contracts/src/plans.ts` (`PLAN_ACTIONS`, params refinement) and the
  snapshot view schema.
- **Who may approve**: check how destructive plans are kept out of chat approval
  (`qa-confirmations.ts`, `vm-actions.tsx`). `snapshot.delete` must go the same way, and a test
  must prove it.
- **Job**: follow `scheduler/jobs/drill-propose` (TASK-40) and the `drills/job.ts` pattern.
- **Web**: `apps/web/app/components/vm-snapshots.tsx` and the route
  `estate.vms.$vmid.snapshots.tsx`.
- **Config**: `apps/server/src/config.ts`, plus `docs/deploy.md` for the reference rows.
- **Goldens**: `apps/server/test/fixtures/mcp-tools-list*.golden.json` (`UPDATE_GOLDEN=1`).
  The diff must show only `plan_change` and `list_snapshots`.

## Project rules

- No real host names in fixtures.
- No live hypervisor calls.
- Never hand-edit `backlog/`.
