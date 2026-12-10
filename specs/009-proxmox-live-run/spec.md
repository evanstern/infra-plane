# Feature Specification: Run the Proxmox adapter's live suite against a real host

**Feature Branch**: `task-15-proxmox-live-suite`

**Created**: 2026-12-09

**Status**: Draft

**Input**: Backlog TASK-15. Slice 1 shipped a Proxmox VE adapter that has only run against
recorded HTTP fixtures (TASK-7 follow-up: "Proxmox adapter not yet run against a real host").
Operator decision of 2026-12-09: a production deployment connects to Proxmox only after the
opt-in live suite passes against the real host.

## Context

`packages/hypervisor-proxmox/test/live.test.ts` is the opt-in live suite. It is skipped unless
`IP_TEST_PVE_URL`, `IP_TEST_PVE_TOKEN_ID`, `IP_TEST_PVE_TOKEN_SECRET` and `IP_TEST_PVE_VMID` are
set. It has two tests:

1. A read test: nodes, the VM, its config fingerprint, snapshots, and a precheck refusal.
2. A write test: start if stopped, reboot, create a snapshot, roll back to it, read the task
   log, and start again if the VM was running. The rollback leaves the VM stopped. The snapshot
   stays behind, because the port cannot delete snapshots.

The token and its role come from `docs/deploy.md` ("Proxmox access"). Only the operator creates
them.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Prove the adapter reads a real host (Priority: P1)

The operator wants evidence that infra-plane's inventory matches the real Proxmox host before
pointing production at it.

**Why this priority**: inventory is read-only and is the first thing production shows.

**Independent Test**: run the live suite's read test against the real host with the
least-privilege token. It passes.

**Acceptance Scenarios**:

1. **Given** the InfraPlane role and a privilege-separated token, **When** the read test runs,
   **Then** it lists nodes, reads the named VM with a 40-hex config fingerprint, and lists its
   snapshots.
2. **Given** the same token, **When** the adapter meets a missing privilege, **Then** its error
   names the missing privilege (recorded if observed; not provoked on purpose).

---

### User Story 2 - Prove the gated actions work on a throwaway VM (Priority: P1)

The operator wants evidence that reboot, snapshot and rollback work on the real host, without
risk to any VM that matters.

**Why this priority**: these are the write actions production will gate.

**Independent Test**: with the operator's approval, run the write test against the one VM the
operator named as throwaway. It passes, and the operator then deletes the leftover snapshot.

**Acceptance Scenarios**:

1. **Given** the operator's approval and the throwaway VM, **When** the write test runs, **Then**
   the reboot, snapshot and rollback tasks each end `ok`, and the rollback's task log has lines.
2. **Given** the write test ended, **When** the orchestrator reports, **Then** it names the
   leftover snapshot for the operator to delete.

---

### User Story 3 - Record what the run proved (Priority: P2)

Whoever deploys production later needs to know what was tested, on which commit, with which TLS
setting, without any site value entering the public repository.

**Why this priority**: the homelab production card (its Proxmox step) is gated on this record.

**Independent Test**: read TASK-15's notes. They hold the commit tested, the pass or fail of each
test, the TLS setting chosen and each failure's fix or card. No tracked file holds a host name,
address, token id or VM id.

**Acceptance Scenarios**:

1. **Given** the runs ended, **When** the card is read, **Then** it holds the commit, each
   result, and the TLS choice.
2. **Given** a test failed, **When** the cause is in the adapter, **Then** the fix lands in this
   task's PR with a fixture-based regression test, and the live suite passes again.

### Edge Cases

- **Self-signed certificate.** The operator chooses a private CA file (preferred) or insecure TLS.
  The choice is recorded.
- **Token lacks a privilege.** The run stops. The orchestrator reports the adapter's error text to
  the operator, who fixes the role. Agents never change Proxmox permissions.
- **VM has a lock or is a template.** The suite's `findRef` fails clearly. The operator names
  another VM.
- **Test times out mid-rollback.** The orchestrator reports the VM's state and stops; the operator
  recovers the VM by hand.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The run MUST use a privilege-separated token holding only the five privileges in
  `docs/deploy.md`.
- **FR-002**: The write test MUST run only against the VM the operator named, and only after the
  operator's explicit approval in session (runbook OC-4).
- **FR-003**: The token secret MUST reach the test only through the process environment of one
  command. It MUST NOT be written to a file in the repository, printed, or pasted into chat.
- **FR-004**: The read test MUST pass before the write test runs.
- **FR-005**: Every adapter defect found MUST be fixed in this task with a fixture-based
  regression test, or carded with the evidence.
- **FR-006**: The results, the commit tested and the TLS choice MUST be recorded in TASK-15's notes.
- **FR-007**: `docs/deploy.md` MUST gain any correction the run proves necessary (for example, a
  missing privilege). If none is needed, the notes say so.
- **FR-008**: No tracked file MAY contain a host name, address, token id or VM id.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Both live tests pass against the real host on the tested commit.
- **SC-002**: Zero site values appear in the change, by the denylist and gitleaks scans.
- **SC-003**: The homelab production card can enable Proxmox citing only TASK-15's notes.

## Assumptions

- The operator has a VM that can be rebooted and rolled back without harm.
- The operator's workstation can reach the Proxmox API.
- The live suite covers the actions production gates. Shutdown is covered by the reboot path
  and the start path, and is not added here.
