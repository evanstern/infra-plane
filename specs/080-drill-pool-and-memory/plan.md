# Plan: Drill pool, memory limit and safe devices

Tier: sonnet. The design decisions in `spec.md` settle every judgment call.

| File | Change |
| --- | --- |
| `packages/drill-proxmox/src/adapter.ts` | Options `pool`, `memoryMib`, `restoreTimeoutMs`; D1 to D5 |
| `packages/drill-proxmox/test` | The fixture models permissions and pools; SC1 to SC5 |
| `apps/server/src/config.ts`, `drill-wiring.ts` | The three settings (D1, D2, D4, D6), SC6 |
| `packages/core/src/app/gate-drill.ts` | Only if a step limit is shorter than the restore budget (D4) |
| `docs/restore-drills.md`, `docs/deploy.md`, the example environment file | Settings, rights (D7), what the adapter changes |

Fixture data stays invented. No real host, address or id enters the repository.
