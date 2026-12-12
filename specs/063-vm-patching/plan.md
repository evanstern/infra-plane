# Implementation Plan: Patch a VM through a gated plan

**Spec**: [spec.md](spec.md). Task TASK-104, spec 063.

## Patterns to follow

- **Port:** `packages/core/src/ports/host-facts.ts`, the pattern for the new
  `host-actions.ts`.
- **Adapters:** `packages/host-fake` and `packages/host-ssh` (`collector.ts`, `parse.ts`,
  `ssh.ts`, `known-hosts.ts`, `errors.ts`). The patch script and its parser sit beside the
  collector.
- **Family:** `packages/core/src/app/gate-drill.ts` (TASK-40), the newest family pattern.
  `gate-workload.ts` is also a reference.
- **Guard:** `packages/core/src/domain/risk.ts` (`RISKY_ACTIONS`). The guard needs a VM target:
  find how it resolves a target VM for snapshotting (TASK-64) and map `vm:<vmid>` host targets
  to it.
- **Hygiene service:** `packages/core/src/app/hygiene/*`, for collect-now and the pending set.
- **Inbox:** `packages/core/src/app/inbox/kinds/hygiene-attention.ts`. Its secondary action
  follows `backup.unproven`.
- **Web:** `apps/web/app/components/health/hygiene-section.tsx`, plan-card in `packages/ui`,
  and the drill links pattern (`components/backups/drill-links.tsx`).
- **Config:** the hygiene hosts file schema in `apps/server/src/config.ts`, around line 468.

## Rules

- Public repo: no real host names or addresses in fixtures.
- No live SSH.
- Never hand-edit `backlog/`.
