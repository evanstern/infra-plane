# Deviations: Storage health (spec 060, TASK-43)

Each entry names what the spec, plan or research said, what was built, and why.

## D1. DSM field names are unverified against a live DSM (R2, T006)

Research R2 already requires this record. The fixture server in
`packages/storage-synology/test/fixtures/dsm-fixture-server.ts` encodes the shapes recalled from the
DSM web API documentation and from R2, and nothing has been run against a real DSM. Assumptions to
check before production:

- `SYNO.API.Auth` `login` (version 6) returns `data.sid`; error codes 400 to 410 are credential
  problems; 105 is "no permission"; 106 and 119 are session timeout or unknown session.
- `SYNO.Storage.CGI.Storage` `load_info` (version 1) returns `data.volumes[]` with `id`,
  `display_name`, `vol_path`, `status` and `size.total` and `size.used` as strings of bytes. Statuses
  other than `normal`, `degraded` and `crashed` map to `unknown`.
- `SYNO.Core.Share` `list` (version 1, `additional` `["vol_path","share_quota","quota_value"]`)
  returns `data.shares[]` with `name`, `vol_path`, `quota_value` and `share_quota_used`. The adapter
  reads both quota fields as **megabytes** (MiB, 1 048 576 bytes), `0` meaning no quota. The units
  and the name `share_quota_used` are the least certain assumptions.
- A share's volume is found by matching its `vol_path` to a listed volume's `vol_path`; a share on
  a path no listed volume has gets `volumeId: null`.

## D2. Login is a POST, not a GET (R2, T006)

R2 sends the login as `GET .../entry.cgi?...&passwd=...`. The adapter sends every call, login
included, as a form-encoded POST to `/webapi/entry.cgi`, so the password and the session id are
never in a URL (proxy and access logs). DSM is believed to accept POST on `entry.cgi`; to be
verified with D1.

## D3. Share protocols are not read from DSM (R1, T006)

R1 gives a share `protocols`. The share list DSM returns does not say which protocols serve a
share, and the APIs that do (the NFS and SMB privilege lists) are not in R2. The adapter reports
the protocols its options name, default `["other"]`. The composition root can pass `["nfs"]` for a
deployment known to serve NFS. A later card can read the privilege APIs.

## D4. TLS is tested by option, not by handshake (R2, T006)

The adapter takes a `ca` PEM string and `insecureTls` as the Proxmox client does, and uses
`node:https` when the URL is `https:`. The fixture server speaks plain HTTP; no certificate is
generated in the tests, so the CA path is exercised only by type and by reading. Reading the CA
file from `caFile` is the composition root's job (phase 4).

## D5. Capacity: `full` takes the warn hue, so the reserved-hue list grows (R7, T004)

Rule 4 of the additions proposal keeps the `warn` hue for the state named `destructive`. The spec
settles that Capacity `full` uses `warn` ("danger is reserved for `expired` and `down`").
`reservedHues.warn.states` in `packages/ui/src/styles/contrast-pairs.json` therefore lists `full`
as well. The check still holds the other direction: any state on the warn hue must be listed, and a
listed state must be warn.

## D6. Capacity joins the Inbox view set (R7, T004)

A `storage.will-fill` Inbox item carries a Capacity pill beside Plan, Check and the other
families. Rule 5 compares solid-rung icons across the families a view shows together, so
`Capacity` is added to the `Inbox` view set in `contrast-pairs.json`. `full` uses a new
`HardDrive` icon, so it shares no solid icon with another family. Icon keys `TrendingUp` and
`HardDrive` are new. The additions proposal keeps no "built list", so there was nothing to update
there.

## D7. `MountProbePort.probe` takes request objects, and the port adds `isSafeMountPoint` (R3, T003)

R3 types `probe(host, mounts: { mountPoint, mode }[], deadline)`. The port names that element type
`MountRequest` and exports `isSafeMountPoint` (`^/[A-Za-z0-9._/-]+$`, no `..` segment) so every
adapter validates the same way. R4 names the regex only; the `..` rule is stricter and is applied
in the deployment-file schema too. An unreachable host is a per-mount `unreachable` result, not a
thrown error, so one dead host does not hide the others.

## D8. Check kinds also widen the check-source port (R6, T002)

R6 says to add `share` and `volume` to the check kinds. They are added to the contracts
(`CHECK_KINDS`) and to the core `SourceCheckKind`, because the storage service is a check source
and returns them through that port. The check-source contract suite accepts the two new kinds.

## D9. Retention cannot delete (R5, T003)

R5 prunes `capacity-sample` past retention "through the store's delete if the store supports it,
else kept". The record-store port has no delete, so no pruning is possible yet. The record type is
registered with `conditionalWrite` required, like the other generic types, and retention stays
advisory until the port gains a delete. The sampling loop (phase 3) must still write one record
per subject per interval under a deterministic id so a restart does not duplicate it.

## D10. Error codes are appended last in the registry (T002)

The four `storage.*` codes follow `agent.run_finished`. An existing contracts test located the
runtime codes by their distance from the end of the registry; it now locates them by name, which
does not break when a later card appends codes.

## D11. Demo hosts and the seeded history (quickstart, T005)

The demo mount hosts are `web-01.example.internal` (VM 9001) and `db-01.example.internal` (VM 9002),
the VM ids of the fake hypervisor. `storage-fake` exports `demoCapacityHistory`, which returns 60
days of samples every 6 hours (not hourly) for each share and volume; the composition root writes
them to the record store as `capacity-sample` records. They are plain data because an adapter
package may not depend on the store.

## D12. SSH probe: any failing `stat` is stale; stdout is one script (R4, T007)

R4 says exit 124 (the `timeout` kill) means `stale`. The probe also treats any other non-zero
`stat` exit (a stale file handle, an I/O error) and a missing `@@STAT` line as `stale`, because in
each case the mount does not answer. R4's "one fixed command per host" is built as one `ssh`
invocation that runs `findmnt` and then one bounded `stat` per mount (joined by `;`), so a host with
three mounts costs one connection. The stats run one after another: the caller's deadline for a
host should allow `connect timeout + mounts x stat timeout`.

## D13. SSH probe: authentication problems throw Forbidden (R3, T007)

R3 gives only `unreachable` for a host the probe cannot reach. A host that is reachable but
refuses the key, or whose host key no longer matches the known-hosts file, is a configuration fault,
so the probe throws `PortError("Forbidden")` for it instead of reporting every mount `unreachable`.
The storage service (phase 3) must turn a thrown error into a silent check with the reason.

## D14. Remount docs ship in `docs/storage.md` now (T007, T018)

T007 asks for the remount script and sudo rule to be documented; T018 owns `docs/storage.md`. The
file is created here with the probe and remount sections, and says that the rest is written with the
web phase. T018 extends it rather than starting it.

## D15. The SSH client is installed in the runtime stage (T007)

The Dockerfile had no `openssh-client`. It is installed in the runtime stage with `apt-get`, as the
only added package, before `USER node`. Not built locally (no Docker in the sweep); the layer is the
standard Debian package install on the pinned `node:26-slim` base.
