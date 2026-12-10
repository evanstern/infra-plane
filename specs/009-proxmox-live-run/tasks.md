# Tasks: Run the Proxmox adapter's live suite against a real host

**Input**: `specs/009-proxmox-live-run/` (spec.md, plan.md). Runbook OC-3 and OC-4 gate this work.

## Phase 1: Setup (operator checkpoint OC-3)

- [x] T001 The operator creates the InfraPlane role and a privilege-separated token per `docs/deploy.md`, and stores the secret in Vaultwarden
- [x] T002 The operator names the throwaway VM and chooses the TLS setting (private CA file or insecure TLS); record the TLS choice on the card (no VM id)

## Phase 2: User Story 1 - Prove the adapter reads a real host (Priority: P1)

- [x] T003 [US1] Run the read test only (`-t "reads inventory"`) with the secret in the command's environment; record the result and the commit on the card
- [x] T004 [US1] Triage any failure per plan.md (environment, adapter, suite); for an adapter defect, dispatch a fix with a redacted fixture and a regression test, then re-run T003

## Phase 3: User Story 2 - Prove the gated actions on a throwaway VM (Priority: P1)

- [x] T005 [US2] State to the operator which steps are destructive (start, reboot, snapshot, rollback leaves the VM stopped) and on which VM; wait for approval (OC-4)
- [x] T006 [US2] Run the write test (`-t "reboots, snapshots"`); record the result and the leftover snapshot's name on the card for the operator to delete
- [x] T007 [US2] Triage any failure as in T004 and re-run T006 after a fix

## Phase 4: User Story 3 - Record what the run proved (Priority: P2)

- [x] T008 [US3] Amend `docs/deploy.md` with any correction the run proved, or note on the card that none was needed
- [x] T009 [US3] Run `pnpm check` and `bash scripts/check-denylist.sh`; confirm no site value is in the diff

## Dependencies

Phase 1 blocks everything. Phase 2 blocks Phase 3. Phase 4 runs last.

## Dispatch grouping

Phases 1, 2 and 3 are operator and orchestrator steps (running tests is verification). Only an
adapter defect found in T004 or T007 is dispatched, one dispatch per defect, to `sonnet-implementer`.
