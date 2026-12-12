# Plan: Skipped disks, size warning and gentler backups

Tier: sonnet. The design decisions in `spec.md` settle every judgment call.

| Area | Change |
| --- | --- |
| `packages/hypervisor-proxmox` | D4 disk facts for the port, D12 fleecing parameter, D13 checks |
| `packages/core` hypervisor port and fake | Included and skipped disks of a VM, without device paths |
| `packages/core/src/app/backups` | Skip-list service (D1, D2), modelled on `hygiene/host-access.ts`; the estimate (D7) |
| `packages/core/src/app/gate.ts` | D4 refusal, D9 warnings, D10 and D11 on approval |
| `packages/core/src/app/operations` | D3, operator-only writes |
| `packages/contracts` | Skip-list schemas, plan `warnings`, approval `overrideWarnings`, the shared error code |
| `apps/server` | `IP_BACKUP_SKIP_FILE`, `IP_BACKUP_WARN_SIZE_GB`, `IP_BACKUP_FLEECING_STORAGE`, wiring, routes |
| `apps/web` | Plan page (D6, D11) and Settings, "Skipped disks" |
| `docs/deploy.md`, `docs/backups.md` or the present backup page | The skip list, the root-only step, the limit, fleecing and `bwlimit` |

Fixture data stays invented. No real host, address or device serial enters the repository.
