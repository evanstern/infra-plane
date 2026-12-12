# Feature Specification: Service and archive restore drills

**Feature Branch**: `claude/project-thread-moenit` (task TASK-106)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-106. It builds on TASK-40 (spec 049, ADR-0040): drills restore hypervisor VM
backups into throwaway VMs. This card adds drills for service subjects whose backups are files in
the archive folder that the Backups page already reads (`IP_BACKUP_ARCHIVE_DIR`, spec 030). It
uses the in-guest check kinds of TASK-105 (spec 067) where they fit. It is in lane A of wave 3.
Spec numbers 063 to 067 of lane A's block are used, so this spec takes 082.

## Operator answers

Asked once by decision cards. Evan answered both on 2026-12-12 at 10:18Z, each with the
recommended option.

- **Archive tool.** First, the archive folder infra-plane already reads: tar or zip files with
  `.sha256` sidecars, one folder per service. restic and Borg adapters come later.
- **Where it runs.** A scratch folder on a drill host, reached over SSH through the host access
  that Settings already manages (TASK-125). Files and commands are checked there, then the folder
  is deleted. No service is started.

Settled by artifacts, not asked:
- How a service maps to its archive: the backup subjects file (`IP_BACKUP_SUBJECTS_FILE`) and the
  archive folder layout `<dir>/<service>/<archive>` already map them (spec 030).
- Every integration is a port with adapters chosen in config, documented for AI-guided setup, and
  configurable in the app and/or by config (Evan's standing rules).

## Decisions this spec makes

- **D1. Drill targets by source kind.** `DrillSourceKind` gains `archive`. The app can hold one
  drill adapter per source kind at once: `IP_DRILL` stays the adapter for hypervisor VM backups,
  and the new `IP_DRILL_ARCHIVE` picks the adapter for archives (`ssh` or `fake`). A `drill.run`
  plan picks the adapter by the subject's backup kind: `vm:` subjects use the hypervisor adapter,
  `service:` subjects with archive backups use the archive adapter. Either can be set alone.
- **D2. The `drill-archive-ssh` adapter** (new package), behind `DrillTargetPort`:
  - **Pool.** A drill host (`IP_DRILL_ARCHIVE_HOST`, an entity in host access, for example
    `vm:9001`) and a base folder on it (`IP_DRILL_ARCHIVE_BASE`, absolute, for example
    `/var/tmp/infra-plane-drills`). The base is refused at startup when it is `/`, has fewer than
    two path parts, or holds `..`. Each drill gets `<base>/drill-<planId>` with a marker file
    `.infra-plane-drill` naming the plan.
  - **Account.** The host access record gains an optional `drill` account, `{ "user",
    "identityEnv" }`, like `patch` (TASK-104). Settings host access edits it in the app as it
    edits `patch` (TASK-125). The docs say to create an unprivileged user that owns the base folder
    and nothing else. A host without a `drill` account is refused at startup, naming the host.
  - `prepare`: checks free space on the host is at least twice the archive size (else
    `Conflict`, "not enough space on the drill host"), creates the folder and marker, streams the
    archive from the app over SSH, checks its SHA-256 against the sidecar on arrival (else the
    drill fails as "archive changed in transit"), and unpacks it into `<folder>/root` with the
    format's own tool. It never starts anything.
  - `start`: a no-op that refuses a folder without the marker.
  - `probe`: `file` checks resolve paths inside `<folder>/root` (an absolute path in the check
    is taken relative to the root; a path that escapes the root after resolution fails the check);
    `command` checks (spec 067) run as the drill account with the root as the working folder.
    `boot`, `agent`, `http` and `database` are not supported by this adapter, and the config
    refuses them for archive subjects at startup.
  - `teardown`: removes the folder after checking it is directly under the base and holds the
    marker. `listLeftovers` lists marked folders under the base.
  - `capabilities()`: sources `archive`; checks `file`, `command`; exec true.
- **D3. Unpacking is format drivers**, chosen by file name: `.tar`, `.tar.gz`/`.tgz`,
  `.tar.zst`, `.tar.xz` and `.zip`. Each driver names the tool it needs on the drill host and
  refuses entries with absolute paths or `..` before unpacking (it lists first, then unpacks with
  options that do not follow or create links outside the root and do not keep owners). An archive
  of another kind is refused at plan time, naming the file. A new format is a new driver entry.
- **D4. The `drill-archive-fake` adapter** (new package) for tests and the demo: an in-memory
  pool with fixtures for a pass, a missing file, a changed-in-transit archive, a refused entry
  (`../`), not enough space and a failed teardown. `IP_DRILL_ARCHIVE=fake` is refused in
  production.
- **D5. Which archive.** `drill.run` on a service subject takes `backupId` (default: the newest
  archive whose sidecar verified). An unverified or missing archive is refused at plan time. The
  fingerprint holds the archive's file name, size and sidecar hash; a change before apply is drift.
- **D6. Plan steps** stay as spec 049 (restore, start, check, record the proof, tear down, with
  tear-down always run). The preview names the drill host, the scratch folder, the archive and its
  size, the unpack tool and "no service is started".
- **D7. Proofs and views.** The proof's `restoredTo` is "scratch folder on <host entity>". The
  service subject's Backups view gains the same Drills section as VM pages (latest drill, "Plan a
  drill", declared checks). `backup.unproven` gains "Plan a drill" on service subjects when an
  archive adapter is configured. `drill.leftover` and the `drill.propose` job cover archive
  targets too. No new page, state family or inbox kind.
- **D8. Config.** `IP_DRILLS_FILE` accepts `service:<name>` subjects with `files` and `checks`
  (command only). `IP_DRILL_ARCHIVE_MAX_GB` (default 50) refuses larger archives at plan time.
  Every new setting is schema-checked at startup with errors naming the docs section.
- **D9. ADR-0047** records the second adapter kind, the scratch-folder pool and marker rules, and
  the unpack safety rules. It extends ADR-0040.

## User Scenarios & Testing

### User Story 1: Prove a service archive restores (P1)

The operator opens the photos service's Backups view and picks "Plan a drill". The preview names
the drill host, the newest verified archive (2.1 GB), the scratch folder and "no service is
started". On apply, the archive is copied, checked, unpacked, the declared file and command
checks pass, the folder is removed and a passed proof "by drill" is listed.

### User Story 2: A bad archive fails honestly (P1)

An archive holds a `../etc/passwd` entry. The drill refuses to unpack it, records a failed proof
naming the entry, removes the folder, and the `backup.restore-failed` item appears.

### User Story 3: Drills are proposed for services too (P2)

The weekly "Propose restore drills" run proposes a plan for a declared service whose proof is
stale, next to the VM proposals.

### Edge cases

- Not enough space on the drill host: refused before copying.
- The archive changes between plan and apply: drift.
- The sidecar does not match on arrival: failed proof, folder removed.
- The unpack tool is missing on the drill host: failed proof naming the tool.
- Tear-down fails or a marked folder is found with no applying plan: `drill.leftover` with a
  clean-up plan.
- A teardown target outside the base or without the marker: refused and audited.
- Only `IP_DRILL_ARCHIVE` is set: VM subjects show drills as not configured, services work.

## Requirements

- **FR-001** Source kind `archive` and adapters per source kind (D1).
- **FR-002** `drill-archive-ssh` with the pool, account, prepare, probe, teardown and leftover
  rules (D2), using the host access SSH client.
- **FR-003** Unpack drivers and their entry checks (D3).
- **FR-004** `drill-archive-fake` (D4) and demo wiring: one demo service with a passing drill.
- **FR-005** Archive choice, refusals and fingerprint (D5); plan preview wording (D6).
- **FR-006** Views, inbox action, leftover and propose job for services (D7).
- **FR-007** Config and the `drill` account in host access, in the file and in Settings (D8, D2).
- **FR-008** ADR-0047 and `docs/restore-drills.md`: a section for archive drills with the
  drill host setup (account, base folder ownership, tools per format), every key, a copy-paste
  example and how to verify it.

## Success Criteria

- **SC-001** In the demo, a service drill goes from plan to a passed proof and no folder left.
- **SC-002** Every failure path in the fake ends with no folder left or exactly one
  `drill.leftover` item.
- **SC-003** The SSH adapter's command sequence matches recorded fixtures (space check, mkdir and
  marker, copy, hash, list, unpack, checks, guarded remove), and it never runs a remove outside
  the base or without the marker.
- **SC-004** An archive with an absolute or `..` entry is never unpacked.

## Assumptions

- The SSH adapter is proven against fixtures and a local SSH test server only. A drill on a real
  host is a write and needs Evan's go-ahead.
- restic, Borg and other archive tools are later adapters (card answer).
- Starting a service from the restore (for http or database checks) is out of scope; a later
  card can add a container or VM target.
