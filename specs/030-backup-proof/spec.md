# Feature Specification: Backup proof

**Feature Branch**: `task-39-backup-proof`

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Slice 3 of infra-plane (Backlog TASK-39), backup proof. The operator
sees, per service and per VM, when its backup last ran, whether it verified, its size trend, and
how old its last proven restore is. Things with no backup are flagged. Operator decisions
(2026-12-11, recorded on TASK-39): (1) a backup-source port with two adapters: hypervisor VM
backups through the hypervisor API, and an archive-directory adapter that reads per-service
archives and their sha256 checksum sidecars; (2) the gap finder is declared-only for now: VMs
with no hypervisor backup, plus services in a configured list with no archive; (3) the slice's
write action is 'back up this VM now' through the plan/approve/apply gate, with the task log
streamed; (4) restore proof is an infra-plane record type that the operator records with
evidence. Backup state is also a live context source for cited Q&A."

## Context

This is infra-plane's third vertical slice (ADR-0004). Slice 1 built the inventory, the write
gate, the audit log, the record store and the MCP server. Slice 2 built cited Q&A over context
sources. This slice reuses all of them.

The problem it solves: a backup that runs is not a backup that works. Operators commonly have
backups whose verification nobody reads, backups that silently capture an empty directory, data
that was never added to any backup, and restore procedures that were never rehearsed. This slice
makes each of those visible, per protected thing, in one place.

Two kinds of actor use the product, as in slice 1:

- **Operator**: a signed-in person. Only an operator can approve a plan or record a restore proof.
- **Agent**: an automated client with its own credential. An agent can read backup state and can
  propose a "back up now" plan. It can never approve a plan or record a restore proof.

Terms used throughout:

- **Subject**: one thing that should be backed up. In this slice a subject is either a VM known
  to the hypervisor, or a service named in the deployment's declared service list.
- **Backup**: one backup artifact observed at a source: a hypervisor backup of a VM, or an
  archive file for a service.
- **Backup source**: a place infra-plane reads backups from. This slice ships two kinds:
  hypervisor backups, and an archive directory with one folder per service.
- **Restore proof**: a dated record that a specific backup was restored and the result checked.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See every subject's backup state (Priority: P1)

The operator opens the Backups page and sees one row per subject: the subject's name and kind
(VM or service), its last backup's time and outcome, the last backup's verification state, its
size, a size trend over recent backups, whether it is overdue, and the age of its last restore
proof. Each row opens a detail view listing the subject's recent backups, newest first. An agent
can read the same state through an agent tool.

**Why this priority**: This is the view the slice exists for. It is useful with no write risk,
and every other story feeds it or acts from it.

**Independent Test**: Connect a hypervisor with at least two backed-up VMs and an archive
directory with at least two service folders, one holding an archive whose checksum sidecar does
not match. Open the Backups page and compare each row with the sources. Call the agent tool and
confirm it returns the same rows.

**Acceptance Scenarios**:

1. **Given** sources with backups for several subjects, **When** the operator opens the Backups
   page, **Then** each subject appears once with last backup time, outcome, verification state,
   size, size trend, overdue state and restore-proof age.
2. **Given** an archive whose checksum matches its sidecar, **When** it is shown, **Then** its
   verification state is "verified".
3. **Given** an archive whose checksum does not match its sidecar, **When** it is shown, **Then**
   its verification state is "failed" and the subject is flagged.
4. **Given** an archive with no sidecar, **When** it is shown, **Then** its verification state is
   "unverified", not "verified".
5. **Given** a subject whose newest backup is less than half the median size of its previous
   backups, **When** it is shown, **Then** the subject is flagged for a size drop.
6. **Given** a subject whose newest backup is older than its expected interval plus grace,
   **When** it is shown, **Then** the subject is marked overdue.
7. **Given** one source is unreachable, **When** the operator opens the page, **Then** subjects
   from the reachable sources still show, and the unreachable source is named with the time it
   was last read. Its subjects show last-known data marked stale.
8. **Given** an agent with a valid credential, **When** it calls the backup-state tool, **Then**
   it receives the same subjects and states the operator sees, and the call is audited.

---

### User Story 2 - See what has no backup (Priority: P1)

The operator sees which subjects have no backup at all, and which backups belong to nothing
known. Gaps sort to the top of the Backups page.

**Why this priority**: Missing coverage is the most dangerous gap, because nothing else in the
realm reports it. It needs only the inventory and the declared service list.

**Independent Test**: Declare three services, of which one has no archive folder. Have one VM
with no hypervisor backup. Put one archive folder in the directory for a service that is not
declared. Confirm the page lists the two gaps and the one undeclared folder.

**Acceptance Scenarios**:

1. **Given** a VM with no hypervisor backup at any source, **When** the page loads, **Then** the
   VM is listed as "no backup".
2. **Given** a declared service with no archive, **When** the page loads, **Then** the service is
   listed as "no backup".
3. **Given** an archive folder whose name matches no declared service, **When** the page loads,
   **Then** it is listed as "undeclared" with its backups, and it is not counted as a gap.
4. **Given** hypervisor backups for a VM that no longer exists, **When** the page loads, **Then**
   they are listed as "orphaned" under their recorded VM identity.
5. **Given** a subject marked "not backed up on purpose" in the declared list, with a reason,
   **When** the page loads, **Then** it is shown with that reason and is not counted as a gap.

---

### User Story 3 - Record a restore proof (Priority: P2)

After restoring a backup somewhere safe and checking the result, the operator records a restore
proof against that backup: when the restore was performed, where it was restored, what was
checked, the outcome (passed or failed), and free-text evidence. The subject's row then shows the
proof's age. A subject with no passed proof shows "unproven".

**Why this priority**: "Proven" must be a recorded fact with a date, not a claim in prose. It
depends on the backups from story 1 being visible to pick from.

**Independent Test**: Record a passed proof against one backup. Confirm the row shows its age.
Record a failed proof against another subject and confirm the row is flagged. Confirm both proofs
are in the audit log with the operator's identity.

**Acceptance Scenarios**:

1. **Given** a subject with backups, **When** the operator records a passed proof against one of
   them, **Then** the subject shows "proven" with the proof's age, and the proof is stored and
   audited.
2. **Given** a subject whose only proof failed, **When** it is shown, **Then** it is flagged
   "restore failed" and shows the failure's date.
3. **Given** a passed proof older than the proof age limit, **When** it is shown, **Then** the
   subject is flagged "proof stale".
4. **Given** a proof whose backup has since been pruned at its source, **When** the proof is
   shown, **Then** the proof keeps its record and notes that its backup is gone.
5. **Given** an agent, **When** it lists its tools, **Then** no tool records a restore proof.
   **Given** a signed-in user who is not an operator, **When** they try to record one, **Then**
   it is refused, and the refusal is audited.

---

### User Story 4 - Back up a VM now (Priority: P2)

The operator, or an agent, asks to back up one VM now. The request goes through the same plan
and approval flow as slice 1's actions. The plan states the VM, the backup target, the backup
mode and the size of the VM's last backup. After approval, the backup runs, its task log streams
live, and the new backup appears in the VM's row when it completes.

**Why this priority**: It is the slice's write action (ADR-0004), and it closes the loop on a
stale or failed backup without leaving infra-plane. It depends on story 1 to show the result.

**Independent Test**: Propose a backup for a VM, approve it, watch the task log stream to
completion, and confirm the new backup appears with its outcome. Propose a second backup while
the first runs and confirm it is refused.

**Acceptance Scenarios**:

1. **Given** a VM on a hypervisor that supports backups, **When** the operator proposes "back up
   now", **Then** a plan is shown naming the VM, the target, the mode and the last backup's
   size, and nothing has changed yet.
2. **Given** an approved plan, **When** it is applied, **Then** the backup starts, its task log
   streams live, and the plan's outcome is recorded when the task ends.
3. **Given** a VM that already has a backup or another operation running, **When** a backup is
   proposed or applied, **Then** it is refused with the reason.
4. **Given** an agent, **When** it proposes a backup, **Then** the plan waits for an operator's
   approval, and the agent cannot approve it.
5. **Given** a hypervisor adapter that does not support backups, **When** the operator views a
   VM, **Then** "back up now" is not offered.
6. **Given** a completed backup, **When** the Backups page refreshes, **Then** the VM's row shows
   the new backup without a reload.

---

### User Story 5 - Ask about backups (Priority: P3)

The operator asks the Ask screen questions such as "when was the database service last backed
up, and has it ever been restored?". The answer cites live backup state, timestamped, and the
relevant restore proofs.

**Why this priority**: It extends slice 2 to the new data at low cost. It is not needed to use
the Backups page.

**Independent Test**: With backups and one restore proof in place, ask about that subject.
Confirm the answer cites the backup state as live state with a read time, and cites the proof.

**Acceptance Scenarios**:

1. **Given** backup state for a subject, **When** the operator asks about its backups, **Then**
   the answer cites the live backup state with its read time.
2. **Given** a document that claims a subject is backed up and live state shows no backup,
   **When** the operator asks, **Then** the answer follows the live state (ADR-0007).

---

### Edge Cases

- A source is unreachable: subjects from other sources still show; the unreachable source is
  named; last-known data is marked stale with its read time.
- An archive is still being written when it is read: a file that changed during the read is
  skipped on this pass and reported as "in progress", never as failed.
- A sidecar is present but malformed: the backup is "unverified", with the reason.
- A checksum cannot be computed within the read budget for a very large archive: the backup is
  "verification pending" until a later pass completes it. A computed result is reused while the
  file is unchanged.
- An archive folder holds files that are not archives: they are ignored, and not counted.
- Two subjects share a name across kinds (a VM and a service called the same): they stay separate
  rows, distinguished by kind.
- The hypervisor reports a backup job failure with no artifact: it shows as a failed backup for
  that VM at that time.
- Clock skew between a source and infra-plane: backup times are shown as the source reports them;
  overdue checks use infra-plane's clock and say so in the detail view.
- The declared service list is empty or missing: only VM subjects and undeclared archive folders
  show, and the page says no services are declared.
- "Back up now" is approved but the VM was deleted before apply: apply is refused as drifted, as
  slice 1 does for any changed target.

## Requirements *(mandatory)*

### Functional Requirements

**Backup sources and state**

- **FR-001**: The system MUST read backups from every configured backup source, and MUST support
  two source kinds: the hypervisor's own VM backups, and an archive directory holding one folder
  per service.
- **FR-002**: For each backup, the system MUST record its subject, time, outcome, size, location
  at the source, and verification state.
- **FR-003**: Verification state MUST be one of: verified, failed, unverified, pending. "Verified"
  MUST mean an actual check passed (a checksum match, or the hypervisor's own verification); the
  presence of a backup alone MUST never count as verified.
- **FR-004**: For archive backups, the system MUST compare each archive's checksum with its
  sidecar. A missing or malformed sidecar MUST yield "unverified"; a mismatch MUST yield "failed".
- **FR-005**: The system MUST NOT recompute a checksum for an archive that has not changed since it
  was last computed.
- **FR-006**: The system MUST refresh backup state on its own at a configurable interval, and the
  page MUST show changes without a reload.
- **FR-007**: When a source cannot be read, the system MUST keep showing last-known state for its
  subjects, marked stale with the read time, and MUST name the failing source.

**Subjects, gaps and flags**

- **FR-008**: The system MUST treat every VM known to the hypervisor as a subject, and every
  service in the declared service list as a subject.
- **FR-009**: The declared service list MUST live in deployment configuration, MUST allow each
  service an expected backup interval, and MUST allow marking a service "not backed up on
  purpose" with a reason.
- **FR-010**: The system MUST flag a subject as "no backup" when no source holds a backup for it,
  unless it is marked "not backed up on purpose".
- **FR-011**: The system MUST list archive folders that match no declared service as
  "undeclared", and hypervisor backups of VMs that no longer exist as "orphaned". Neither counts
  as a gap.
- **FR-012**: The system MUST flag a subject as overdue when its newest backup is older than its
  expected interval plus a grace period. The default interval is one day and the default grace is
  half the interval.
- **FR-013**: The system MUST flag a subject whose newest backup is less than half the median size
  of its previous backups (at least three needed), as a size drop.
- **FR-014**: The system MUST show a size trend per subject over its recent backups.
- **FR-015**: Subjects with any flag (no backup, failed verification, overdue, size drop, restore
  failed, unproven, proof stale) MUST sort above subjects with none, most severe first.

**Restore proofs**

- **FR-016**: An operator MUST be able to record a restore proof against a specific backup, with:
  the time performed, where it was restored, what was checked, the outcome (passed or failed),
  and free-text evidence.
- **FR-017**: Restore proofs MUST be stored as infra-plane records (ADR-0011), MUST NOT be edited
  after recording, and MUST be audited with the operator's identity. A correction is a new proof.
- **FR-018**: Only an operator MUST be able to record a restore proof in this slice. No agent tool
  MUST offer it, and a refused attempt by any other user MUST be audited.
- **FR-019**: A subject MUST show "unproven" when it has no passed proof, "restore failed" when its
  newest proof failed, and "proof stale" when its newest passed proof is older than the proof age
  limit (default 180 days, configurable).
- **FR-020**: A proof MUST keep its record when its backup is pruned at the source, and MUST show
  that the backup is gone.

**Back up now**

- **FR-021**: The operator and agents MUST be able to propose "back up this VM now" as a plan
  through the existing gate (ADR-0009). Only an operator MUST be able to approve it.
- **FR-022**: The plan MUST name the VM, the backup target, the backup mode and the size of the
  VM's last backup, and MUST change nothing until applied.
- **FR-023**: Proposing or applying MUST be refused when the VM already has a backup or another
  operation running, or when the VM changed or disappeared since the plan was made.
- **FR-024**: On apply, the system MUST stream the backup's task log live, as slice 1 does, and
  MUST record the plan's outcome when the task ends.
- **FR-025**: The default backup mode MUST be one that keeps the VM running.
- **FR-026**: The action MUST NOT be offered when the hypervisor adapter reports no backup support.

**Agents, Q&A and audit**

- **FR-027**: Every capability in this slice MUST be available both in the UI and as an agent
  tool: reading backup state, reading one subject's backups and proofs, and proposing a backup.
- **FR-028**: Every agent tool call and every write (proposals, approvals, applies, proofs) MUST be
  written to the audit log.
- **FR-029**: Backup state and restore proofs MUST be available to cited Q&A as a live context
  source, with read times, so answers can cite them (ADR-0007, ADR-0010).
- **FR-030**: The system MUST NOT write, move, delete or prune anything at a backup source, except
  through an approved "back up now" plan.

**Documentation and data hygiene**

- **FR-031**: The deployment documentation MUST describe how to configure each source kind, the
  declared service list and the thresholds, using placeholder values only (ADR-0002).
- **FR-032**: Fakes for both source kinds MUST exist so the demo stack and the tests run with no
  real hypervisor or archive directory.

### Key Entities

- **Subject**: something that should be backed up. Kind (VM or service), name, identity at its
  origin, expected interval, and an optional "not backed up on purpose" reason.
- **Backup source**: a configured place backups are read from. Kind, name, last successful read
  time, current reachability.
- **Backup**: one observed backup artifact. Subject, source, time, outcome, size, location at the
  source, verification state with reason.
- **Restore proof**: an immutable record. The backup it proves, the subject, time performed,
  restore location, checks performed, outcome, evidence, and the operator who recorded it.
- **Backup plan**: a "back up now" plan in the existing gate. The VM, target, mode and last
  backup size; its approval and outcome follow slice 1's plan lifecycle.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With two sources and at least 20 subjects, the operator sees every subject's backup
  state on one page within 3 seconds of opening it.
- **SC-002**: Every subject with no backup, a failed verification, an overdue backup or a size
  drop appears above all unflagged subjects, with no manual filtering.
- **SC-003**: A backup that finishes at a source appears on the open page within two refresh
  intervals, with no reload.
- **SC-004**: An operator can go from "this VM's backup is stale" to an approved, running backup
  in under one minute, without leaving infra-plane.
- **SC-005**: An operator can record a restore proof in under two minutes, and it is visible on the
  subject's row immediately after.
- **SC-006**: No backup is ever shown as "verified" without a passed check. A test with a
  mismatched checksum, a missing sidecar and a malformed sidecar shows failed, unverified and
  unverified.
- **SC-007**: An answer about a subject's backups cites live backup state in every case where
  that state exists.

## Assumptions

- The hypervisor's API exposes VM backups and can start a backup of one VM. The first adapter is
  the slice 1 Proxmox adapter, extended. A hypervisor without that support simply offers no
  hypervisor backups and no "back up now".
- An archive directory is readable by infra-plane as a file system path, mounted read-only into
  its container. Each service has one folder named after the service. Archives are any regular
  files except sidecars; a sidecar is the archive's name plus `.sha256`, in the common
  `checksum  filename` format.
- Hypervisor backups carry no checksum sidecar. Their verification state comes from the
  hypervisor's own verification when it reports one, and is otherwise "unverified".
- Discovered volumes and databases are out of scope. They arrive with the container-runtime slice
  (TASK-45), which will add discovered subjects to the same gap finder.
- Running per-service backup scripts on hosts is out of scope; it needs remote execution, which
  nothing in infra-plane provides yet.
- Scheduled restore drills are out of scope (TASK-40). They will write the same restore-proof
  record, so its shape must not assume a human author beyond this slice's permission rule.
- Notifications about flags are out of scope until alert routing exists (TASK-68).
- Default thresholds (one-day interval, half-interval grace, half-median size drop, 180-day proof
  age) are starting values the deployment can change.
