---
id: TASK-15
title: Run the Proxmox adapter's live suite against a real host
status: In Progress
assignee: []
created_date: '2026-12-10T03:23:00Z'
updated_date: '2026-12-10T20:08:48Z'
labels:
  - proxmox
  - verification
dependencies: []
priority: high
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Proxmox adapter has only run against recorded fixtures (TASK-7 follow-up). Operator decision 2026-12-09: production connects to Proxmox only after the opt-in live suite (pnpm --filter @infra-plane/hypervisor-proxmox test:live, IP_TEST_PVE_* variables) passes. The operator creates the role and the privsep token per docs/deploy.md and stores the secret in Vaultwarden; agents never create tokens. Site values stay out of the repo.

Spec: specs/009-proxmox-live-run
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The operator has created the InfraPlane role and a privilege-separated token, with the secret stored in Vaultwarden
- [ ] #2 The live suite runs against the real host; destructive steps (shutdown, rollback) target only a throwaway VM named by the operator
- [ ] #3 Results are recorded in this task's notes with the commit tested; each failure is fixed here or carded
- [x] #4 TLS choice (private CA file or insecure TLS) is recorded for the production deploy
- [ ] #5 Spec phase: Setup (operator checkpoint OC-3)
- [ ] #6 Spec phase: User Story 1 - Prove the adapter reads a real host (Priority: P1)
- [ ] #7 Spec phase: User Story 2 - Prove the gated actions on a throwaway VM (Priority: P1)
- [ ] #8 Spec phase: User Story 3 - Record what the run proved (Priority: P2)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Gates the Proxmox step of homelab board TASK-138.

Claimed 2026-12-09 by the prod-deploy sweep. Worktree deviation: nested under the session worktree because the harness refuses writes under the root's .worktrees/.

Live run 2026-12-10, commit 76640aa, from the operator's workstation (Remote Control).
- TLS: operator chose the Proxmox cluster CA (pve-root-ca.pem) via IP_PVE_CA_FILE. Insecure TLS never used.
- Environment finding: the host's /etc/hosts carried a stale former address, so the node certificate's SANs lacked the current LAN address (ERR_TLS_CERT_ALTNAME_INVALID). With operator approval: /etc/hosts fixed, pvecm updatecerts --force, pveproxy restarted; same CA, SANs now include the LAN address. Backups kept on the host.
- Environment finding: the stored token secret carried one stray whitespace character (Proxmox answered 401). Operator to clean the vault item. Fixed in code: config rejects whitespace in IP_PVE_TOKEN_SECRET (b1e78e5).
- Read test 'reads inventory, drift fingerprint and snapshots': PASS.
- Write test: FAIL at reboot — the throwaway VM had no installed OS to answer ACPI shutdown (Proxmox: VM quit/powerdown failed - got timeout). Suite defect exposed: waitForTask gave up after ~58 s, before the 120 s reboot timeout, hiding the real task error. Fixed: wall-clock deadline (70487e9). No snapshot was created; nothing to clean up.
- Pending: rerun write test once the throwaway VM has an OS that honours shutdown.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
