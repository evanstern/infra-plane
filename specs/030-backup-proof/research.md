# Research: Backup proof (spec 030)

Each entry gives the decision, why, and what else was weighed. The operator settled four
questions on 2026-12-11 before the spec (TASK-39 notes): both source kinds, a declared-only gap
finder, "back up this VM now" as the write action, and restore proofs as an infra-plane record.

## R1. Where "back up now" lives: the hypervisor port

- **Decision:** add a `vm.backup` action to the existing hypervisor port and gate. The new
  backup-source port only reads.
- **Rationale:** slice 1's gate already gives plans, approval, drift checks, apply, task-log
  capture and audit for hypervisor actions. A backup is a hypervisor task like a snapshot. The
  change is one entry in `PLAN_ACTIONS` plus the exhaustive switch cases in `gate.ts`.
- **Alternatives:** a write method on the backup-source port. Rejected: it would need a second
  gate path for a second port, and the archive source cannot start anything anyway.

## R2. Backup-source port shape

- **Decision:** `BackupSourcePort { name; kind; capabilities(); listBackups(deadline) }`.
  `listBackups` returns every backup the source holds, each tagged with a subject key
  (`vm:<vmid>` or `service:<name>`). Capabilities state how the source verifies
  (`checksum`, `native` or `none`) and whether it reports failed runs with no artifact.
- **Rationale:** the core needs only "what backups exist, for what, and are they checked". The
  gap finder, flags and trends are pure functions in the core over that list plus the subjects.
- **Alternatives:** per-subject queries. Rejected: both sources list cheaply in one call, and the
  page needs everything at once.

## R3. Hypervisor backups through the hypervisor port

- **Decision:** extend `HypervisorPort` with `listBackups()` and `backup(ref, opts)`, and a
  `backups: { list, create }` capability. A small vendor-free adapter package,
  `backup-hypervisor`, implements the backup-source port over any `HypervisorPort`, as
  `source-hypervisor` does for Q&A.
- **Rationale:** the Proxmox connection, token and TLS settings stay in one adapter. The core
  never sees vendor calls (Principle II).
- **Proxmox calls** (the adapter's own concern):
  - Storages holding backups: `GET /nodes/{node}/storage?content=backup`.
  - Backups: `GET /nodes/{node}/storage/{storage}/content?content=backup`. Each item carries
    `volid`, `vmid`, `ctime`, `size`, and `verification.state` (`ok` or `failed`) when the
    storage verifies.
  - Failed runs with no artifact: `GET /nodes/{node}/tasks?typefilter=vzdump&errors=1`.
  - Start: `POST /nodes/{node}/vzdump` with `vmid`, `storage` and `mode=snapshot`. It returns a
    UPID, which is the `TaskRef` the gate already polls and logs.
  - Token privileges: `Datastore.Audit` to list, `VM.Backup` and `Datastore.AllocateSpace` to
    start. `docs/deploy.md` lists them.
- **Verification state:** `ok` → verified, `failed` → failed, absent → unverified.
- **Alternatives:** read the hypervisor's job schedule (`/cluster/backup`) to infer expected
  intervals. Deferred: the declared list sets intervals, and a job is not proof of a backup.

## R4. Archive directory adapter

- **Decision:** `backup-archive` reads a root directory, one folder per service. Every regular
  file is an archive except `*.sha256` sidecars. A sidecar holds `<hex>  <filename>`.
- **Backup time:** the file's modification time.
- **Verification:** stream SHA-256 over the archive and compare with the sidecar. Missing or
  malformed sidecar → unverified, with the reason. Mismatch → failed.
- **Cost bound:** results are cached by path, size and modification time. Each refresh pass hashes
  at most a configured number of bytes (default 2 GiB). The budget is checked between files, never
  mid-file: a pass always finishes the file it started, so an archive larger than the budget is
  verified in one pass. Archives left over show "pending" until a later pass reaches them.
- **In progress:** a file whose size or modification time changed during the read, or that was
  modified less than 60 seconds ago, is reported "in progress" and skipped.
- **Read-only:** the adapter opens files for reading only. The demo and production Compose files
  mount the directory read-only (FR-030).
- **Alternatives:** persist the checksum cache in the record store. Rejected: it is derived state,
  not a record (ADR-0011). After a restart, hashes are recomputed across passes.

## R5. Subjects and the declared list

- **Decision:** subjects are every VM from the inventory plus every service in a declared-list
  file named by `IP_BACKUP_SUBJECTS_FILE` (JSON, validated with zod at start-up).
- **Format:**
  `{ "defaults": { "intervalHours": 24, "graceRatio": 0.5 }, "services": [ { "name": "db", "intervalHours": 24 }, { "name": "cache", "notBackedUp": "rebuilt from source" } ] }`.
  VMs use the defaults; a later card can add per-VM overrides.
- **Rationale:** site data stays in deployment configuration (Principle I). A file suits a list
  better than environment variables.
- **Matching:** archive folder names match service names exactly. Unmatched folders are
  "undeclared". Hypervisor backups whose `vmid` is not in the inventory are "orphaned".

## R6. Flags and thresholds

- **Decision:** a pure core function computes flags per subject, ordered by severity:
  1. no backup;
  2. restore failed;
  3. failed verification (newest backup);
  4. overdue (newest older than interval × (1 + grace));
  5. size drop (newest below half the median of up to 10 previous, at least 3 needed);
  6. unproven (no passed proof);
  7. proof stale (newest passed proof older than `IP_BACKUP_PROOF_MAX_AGE_DAYS`, default 180).
- **Rationale:** the order puts data at risk first and paperwork last.

## R7. Refresh and live updates

- **Decision:** a `BackupService` in the core polls all backup sources every
  `IP_BACKUP_REFRESH_SEC` (default 300) and on `refreshNow()`. The gate's `onApplied` hook
  calls `refreshNow()` after a `vm.backup` apply. The page receives updates over SSE, the same
  way the inventory does.
- **Rationale:** reuses the inventory pattern and its heartbeat. Five minutes is ample for
  backups that run daily, and SC-003 allows two intervals.

## R8. Restore-proof record type

- **Decision:** a new record type, `restore-proof`, append-only, owned by the built-in store.
  Both stores add it to `APPEND_ONLY`. A Postgres migration adds the same trigger the audit type
  has. A correction is a new proof.
- **Shape:** see data-model.md. The proof names its backup by `sourceName` and the source's
  backup id (the hypervisor volume id, or the archive's path relative to the root).
- **Who may write:** operators only, through the API. No agent tool records proofs (FR-018).
  TASK-40's drills will add their own author kind; the record carries an `author` object, not a
  bare user name, so that change is additive.

## R9. Q&A source

- **Decision:** a `source-backups` context source (`kind: live`) over the `BackupService` view.
  Item ids: `backups` (overview), `backup/vm/<vmid>` and `backup/service/<name>`. Locators are
  `live:<id>`; the version is the read time. It is registered in `qa-wiring.ts` next to the
  hypervisor source.
- **Rationale:** same shape as `source-hypervisor`, so citations, freshness and live-state-wins
  work with no Q&A change.

## R11. Backup step deadline and task-log cap

- **Decision:** a `vm.backup` step uses its own deadline, `IP_BACKUP_STEP_DEADLINE_MIN` (default
  240 minutes, range 15–1440), passed to the gate as `backupStepDeadlineMs`. Other actions keep
  the 15-minute default.
- **Rationale:** the gate ends a step `unknown` when its deadline passes. A full VM backup often
  runs longer than 15 minutes, and `unknown` would misreport a healthy backup.
- **Task-log cap:** the existing `TASK_LOG_MAX_LINES` (5,000) cap stays. A backup log is mostly
  progress lines, far below the cap. Reaching the cap never changes the step's outcome.
- **Alternatives:** raise the deadline for every action. Rejected: a stuck power action should
  still surface within 15 minutes.

## R10. ADR impact

- ADR-0005 (ports and adapters): extended by a new port with a contract suite and
  `capabilities()`.
- ADR-0007 (query in place; live state wins): extended by a new live source. Nothing is copied.
- ADR-0009 (gate every write): extended by one action kind. No gate rule changes.
- ADR-0011 (one owning store per record type): extended by one record type that the built-in
  store owns.
- No accepted ADR changes, so no superseding ADR is needed.
