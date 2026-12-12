# Implementation Plan: Edit host access in the app

**Spec**: [spec.md](spec.md). Task TASK-113, spec 064.

## Patterns to follow

- **Record type and audited record writes with preview and inverse:** the catalog writes
  (`update_service`, `packages/core/src/app/catalog-record.ts`) and the inbox writes
  (`packages/core/src/app/operations/inbox.ts`). `OPERATOR_ONLY_OPERATIONS` is in the operations
  registry.
- **Host wiring:** `apps/server/src/host-wiring.ts`, plus `packages/host-ssh` (`ssh.ts` and
  `patch.ts` take target lists today; change them to take a provider).
- **Config:** the hygiene schema in `apps/server/src/config.ts`. Add `IP_HYGIENE=ssh`.
- **Hygiene service and job:** `packages/core/src/app/hygiene/*`. "Test connection" reuses
  collect-now for one target.
- **Settings page:** `apps/web/app/routes/settings.tsx` and
  `components/settings/notifications-section.tsx` (for structure; that one is read-only).
- **Goldens:** `apps/server/test/fixtures/mcp-tools-list*.golden.json`, regenerated with
  `UPDATE_GOLDEN=1`.

## Rules

- No live SSH.
- No key values anywhere.
- Use `example.internal` placeholders.
- Never hand-edit `backlog/`.
