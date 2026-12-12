# Plan: Backup plan checks

Tier: sonnet. The design decisions in `spec.md` settle every judgment call.

| File | Change |
| --- | --- |
| `packages/hypervisor-proxmox/src/backups.ts` | `precheckBackup`: D1 to D9. Move the pure parts (disk parsing, sizes) to a small module if the file grows past one subject. |
| `packages/hypervisor-proxmox/test` (fixture server) | Serve `/access/permissions`, storage `type`, `total` and `avail`, and VM configurations with disks, a cdrom and a physical disk |
| `packages/hypervisor-proxmox/test/backups.test.ts` | SC1 to SC5 |
| `docs/deploy.md` | The backup rights section: what each refusal means and how to resolve it. Replace the sentence that says the plan ends failed. |

Fixture data stays invented. No real host, address or device serial enters the repository.
