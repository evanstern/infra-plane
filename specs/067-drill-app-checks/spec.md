# Feature Specification: Restore drills, database and app checks

**Feature Branch**: `claude/project-thread-moenit` (task TASK-105)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-105. It builds on TASK-40 (spec 049, ADR-0040): drills restore a backup into a
throwaway VM with its network links down, check it, record a proof and tear it down. That first
version passes on boot, the guest agent and declared file checks. This card adds database and
app checks, declared per subject in `IP_DRILLS_FILE`. It is in lane A of wave 3.

## Operator answers

- **Credentials for database checks** (decision card; Evan chose the recommended option on
  2026-12-12 at 09:53Z, "Local admin first, secret refs opt-in"):
  checks run as a local user inside the guest (for example PostgreSQL peer login as
  `postgres`), with no secret. A check may instead name a secret reference that is resolved at
  apply time, when it must log in with a password.
- Settled by earlier answers, not asked again:
  - the restored VM has its links down (spec 049), so a check can only reach it through the
    guest agent;
  - every integration is a port with adapters chosen in config, with docs good enough for an
    AI-guided setup (Evan's standing rule).

## Decisions this spec makes

- **D1. Checks run in the guest through the guest agent.** `DrillTargetPort` gains an `exec`
  capability: `capabilities().exec` is true when the adapter can run a command in the guest and
  read its exit code and output. `drill-proxmox` uses the guest agent's `exec` and
  `exec-status` calls; `drill-fake` scripts the results. Nothing reaches the guest over the
  network, and the network links stay down.
- **D2. Three new check kinds**, each declared per subject in `IP_DRILLS_FILE` under `checks`:
  - `command`: an argv list (never a shell string), an optional `runAs` user, and what to
    expect: `exitCode` (default 0) and an optional `stdoutMatches` regular expression.
  - `http`: a URL on the guest itself (`localhost`, `127.0.0.1` or `[::1]` only; any other
    host is refused at config load), an expected `status` (default 200) and an optional
    `bodyMatches`. It runs inside the guest with `curl`, or `wget` when `curl` is absent.
  - `database`: an `engine`, an optional `database`, a `query`, and what to expect:
    `rowsAtLeast` (default 1) or `valueMatches` on the first cell. It runs the engine's own
    client in the guest.
- **D3. Database engines are drivers in a registry**, not code paths. Each driver turns a
  database check into an argv list and an environment, and parses the client's output. The
  first drivers are `postgres` (`psql`), `mysql` (`mysql`, which also serves MariaDB) and
  `sqlite` (`sqlite3`, with `database` as the file path). A new engine is a new driver
  entry. The `command` kind is the escape hatch for anything else, and the docs show
  `systemctl is-active`, `docker inspect` and `podman inspect` examples as commands, with no
  runtime assumed.
- **D4. Credentials.**
  - Default: no secret. `runAs` names a local user, and the check runs as that user (for
    PostgreSQL the docs use `runAs: "postgres"` with peer login).
  - Opt-in: `secret` names a reference, `{ "env": "<VAR>" }`. The value is read from the
    infra-plane process environment at apply time; the deployment fills that variable from
    Vaultwarden. The plan stores the reference, never the value.
  - The value reaches the guest only in that one command's environment, under the driver's
    variable (`PGPASSWORD`, `MYSQL_PWD`). It is never in the argv, a log line, the audit, the
    proof or the evidence. A reference that is unset at apply time makes that check fail with
    "secret <VAR> is not set", without running it.
- **D5. Waiting for services.** A service may still be starting after the guest agent answers.
  Each new check retries until it passes or its `retrySec` runs out (default 120, at most the
  subject's boot timeout). Every attempt has a `timeoutSec` (default 30).
- **D6. Required and advisory checks.** Each check has `required` (default true). A failed
  required check makes the proof failed, as today. A failed advisory check is listed as failed
  in the proof's checks, and the proof can still pass. Checks keep their declared order, and
  every new check is `not-run` when the guest agent does not answer.
- **D7. Output is kept small and private.** A check's `detail` is one line, for example
  "exit 0, output matched" or "3 rows". Evidence holds at most 1 KB of output per check,
  redacted by the existing redactor. A database check keeps only the row count and the first
  cell, truncated to 200 characters, never whole rows.
- **D8. Config.** `IP_DRILLS_FILE` gains `checks` per subject. The file is schema-checked at
  startup. An error names the subject, the check index and the docs section. Check kinds the
  configured adapter cannot run (no `exec`) are refused at startup. The plan freezes the checks
  as today, and the plan preview lists each new check with how it logs in ("as local user
  postgres" or "with secret PG_DRILL_PASSWORD").
- **D9. Where it shows.** No new page and no new state family.
  - The VM Backups tab's Drills section lists the declared checks, with kind, a short summary
    and "advisory" where it applies.
  - The plan preview and the proof's checks list show the new kinds.
  - `list_drills` returns the new check kinds and results. Its MCP golden changes only in
    those schemas.
- **D10. ADR.** ADR-0046 records the in-guest check model, the driver registry and the
  credential rule. It extends ADR-0040 and does not rewrite it.

## User Scenarios & Testing

### User Story 1: A database check proves the restored data is usable (P1)

The operator declares, for a VM running PostgreSQL, a `database` check with `runAs:
"postgres"`, the query `select count(*) from orders` and `rowsAtLeast: 1`. They plan a drill.
The preview lists the check "as local user postgres". On apply, the drill proof passes, and
its checks show "1 row, first value 1824".

### User Story 2: An app check finds a broken restore (P1)

A VM's app answers `http://localhost:8080/health` with 500 after a restore. The drill retries
for two minutes, then records a failed proof naming the check and the status, tears the VM
down, and the `backup.restore-failed` item appears.

### User Story 3: A password check never leaks its secret (P2)

A MySQL check names `secret: {"env": "MYSQL_DRILL_PASSWORD"}`. The drill passes. The plan,
audit, proof, evidence and logs hold the variable name and never its value.

### Edge cases

- No guest agent: every new check is `not-run`, and the proof fails (as today).
- `curl` and `wget` are both missing: the http check fails with "no HTTP client in the guest".
- The engine's client is missing: the database check fails with "psql not found".
- The secret variable is unset at apply time: that check fails without running.
- An advisory check fails and every required check passes: the proof passes, and the failure
  is listed.
- An http URL that is not on the guest itself: refused at startup.
- The adapter has no `exec`: new check kinds are refused at startup, naming the adapter.

## Requirements

- **FR-001** `exec` capability on `DrillTargetPort`, built in `drill-proxmox` (guest-agent
  exec and exec-status) and `drill-fake` (scripted results) (D1).
- **FR-002** The `command`, `http` and `database` check kinds, with retry, timeout, required
  and advisory (D2, D5, D6).
- **FR-003** A database driver registry with `postgres`, `mysql` and `sqlite` (D3).
- **FR-004** The credential rule: local user by default, opt-in `secret.env` reference, and
  the value never stored or shown (D4).
- **FR-005** Output limits and redaction (D7).
- **FR-006** Config schema, startup errors naming the docs, and refusals (D8).
- **FR-007** Backups tab, plan preview, proof checks and `list_drills` show the new kinds (D9).
- **FR-008** ADR-0046 and `docs/restore-drills.md`: a section per check kind and per engine,
  each with its config keys, a copy-paste example and how to verify it, plus service checks
  for systemd, Docker and Podman written as `command` checks.
- **FR-009** The demo (`IP_DRILL=fake`) declares one passing database check, one passing
  http check and one failing advisory check.

## Success Criteria

- **SC-001** In the demo, a drill with database and http checks goes from plan to a passed
  proof, and the proof lists each check's result.
- **SC-002** A test that greps every stored record, audit entry, log line and evidence string
  from a drill with a secret finds no secret value.
- **SC-003** The Proxmox adapter's exec request sequence (exec, then exec-status until
  exited) matches recorded fixtures, with the argv as a list and the secret only in the
  input environment.
- **SC-004** A declarations file with a bad check fails startup with a message naming the
  subject, the check and the docs section.

## Assumptions

- The Proxmox adapter is proven against fixtures only. A live drill on the real hypervisor
  needs Evan's go-ahead.
- Editing drill declarations in the app is a follow-up card. This card keeps them in
  `IP_DRILLS_FILE`, which Evan's rule allows ("in app and/or via config").
- Service and archive drills are TASK-106.
