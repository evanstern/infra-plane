---

number: 0047
title: Archive drills unpack into a scratch folder on a drill host
date: 2026-12-12
status: Accepted
tags: [architecture, ports, backup, restore, safety, drills]
---

# ADR-0047: Archive drills unpack into a scratch folder on a drill host

## Context

ADR-0040 made a restore drill a gated plan against a throwaway VM, through the drill target port, and
ADR-0046 let checks run in the guest. Both assume the backup is a hypervisor VM backup. A service
that is backed up as an archive file (a `.tar.gz` of a database dump or a data folder, in the
archive folder the archive backup source reads) has no VM to restore into, so its backups stayed
unproven even though they are the ones most likely to be wrong.

## Decision

1. **A second source kind, one adapter per source kind.** A drill backup is a VM backup or an
   archive (`<service>/<file>`, with size and the hash from its sidecar). `IP_DRILL` configures the
   VM adapter and `IP_DRILL_ARCHIVE` the archive adapter. Either may be set alone, or both. The
   gate routes a plan to the adapter of its subject: `vm:<vmid>` or `service:<name>`.
2. **The target is a scratch folder.** The archive adapter copies the archive to
   `<base>/drill-<plan uuid>` on a drill host over SSH (the `drill` account of host access, like
   `patch`), unpacks it and runs the declared checks inside it. A marker file in the folder is the
   only proof that the folder is a drill's: the adapter removes a folder only when the marker is
   present, and refuses any other id.
3. **Unpacking is list first, then unpack with safe options.** A driver exists for `.tar`, `.tar.gz`
   and `.tgz`, `.tar.zst` and `.tar.xz`, and `.zip`. The adapter lists the archive and refuses an
   absolute entry or one with `..` before it unpacks; tar runs with `--no-same-owner` and
   `--no-same-permissions`. The base folder must be a clean absolute path of at least two parts, with only safe characters.
4. **Content problems are a failed proof, not a failed restore.** A new first check kind,
   `unpack`, reports the hash comparison (the copy must match the sidecar hash), the listing and the
   unpack. A hard failure (no space, host unreachable, copy failed) fails the restore step and
   records nothing. Teardown always runs.
5. **Service checks are files and commands only.** No VM boots, so `http`, `database`, boot and
   guest-agent checks are refused for a `service:` subject at start-up. Commands run with the
   unpacked folder as working directory, as the unprivileged drill account.
6. **The plan pins the archive.** The fingerprint carries the backup id, the size and the hash; an
   archive that changes after planning is drift and the plan is invalid. Archives larger than
   `IP_DRILL_ARCHIVE_MAX_GB` (default 50), or needing less than twice their size free, are refused.
7. **Proposals and leftovers.** An unproven service backup raises a `backup.unproven` inbox item with
   "Plan a drill"; the propose job plans service drills too. A leftover scratch folder raises
   `drill.leftover` and is removed by `drill.cleanup` with `pool: "archive"`.

ADR-0040 is extended, not changed: its port, gate family, proof rules and teardown rules hold.

## Consequences

- Archive-backed services can be proven restorable without a VM or a hypervisor.
- The drill account is a new credential. It owns the base folder and nothing else; the setup is
  documented in `docs/restore-drills.md` and `docs/host-hygiene.md`.
- host-ssh gains streamed stdin so an archive is copied without being held in memory.
- A tool missing on the drill host shows as a failed `unpack` check that names the tool.

## References

- ADR-0040, ADR-0046, ADR-0041, ADR-0042
- `specs/082-archive-drills/`
