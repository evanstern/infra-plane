# Implementation Plan: Shares re-scan, declared shares, permission reasons, grouping

**Spec**: [spec.md](spec.md). Task TASK-146. No ADR (D8): this extends ADR-0032 and follows ADR-0043.

## Summary

Find and fix why a NAS change was missed (deviations.md), add an on-demand re-scan, declared
shares layered over a file baseline, permission reasons for declared-but-hidden shares, and group
Shares by instance then folder in the page, tree and breadcrumbs.

## Patterns followed

| Need | Pattern |
| --- | --- |
| File baseline plus app record, tombstone remove | `packages/core/src/app/hygiene/host-access.ts`, ADR-0043 |
| Record type | `RecordType`, `apps/server/src/record-types.ts`, `startup-checks.ts` |
| Read operation in the default tool set | `packages/core/src/app/operations/storage.ts`, `tool-sets.ts`, goldens |
| Fake with demo control port | `packages/storage-fake` (control port 9504) |
| API routes with `audited` | `apps/api/src/api/storage.ts` |
| Settings section | `apps/web/app/components/storage/storage-settings.tsx` |

## Design

- **Port**: optional `accessMode()`, `account()`, `refresh()`, `permissionFix(name)` on `StoragePort`.
- **Service**: per-instance scan joined while running (`scanInstance`), `rescan`, `instanceShares`,
  `declareShare`, `removeDeclaredShare`; `StorageInstanceView` gains scan times, mode, account and counts.
- **Record**: `storage-share` (`instance`, `name`, `note`, `disabled`, `removed`), id `storage-share:<instance>/<name>`.
- **Config**: `instances[].shares: [{name, note?}]` in `IP_STORAGE_FILE`; the demo declares `nas-b/downloads`.
- **API**: as spec D6. **Operation**: `storage_rescan` (read).
- **Web**: `/estate/shares`, `/estate/shares/:instance`, tree Shares > instance > share, breadcrumbs, Settings.
