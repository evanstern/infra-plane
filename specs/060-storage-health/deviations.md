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

## D16. Forecast details the research leaves open (R5, T008)

R5 gives the history minimum as "at least 7 days span and at least 24 samples"; the samples count is
an internal default (`minSamples`, 24), not a config key, because the deployment file carries only
`minDays`. Two choices R5 does not state: a subject at or past `fullPct` is `full` whatever its
history (it is a fact, not a forecast), and the live reading counts as one more point once it is
newer than the newest stored sample, so a share that is already full is named full on the first poll
and `usedPct` is never older than the last read. A fill date that the fitted line placed before the
newest sample is moved to the newest sample.

## D17. A source check can name its own entity (R6, T010)

R6 places a mount check on the share "and also on the VM through the host's placement". The health
service places a check on one entity from its group and name, so one check could not be on both.
`SourceCheck` (core check-source port) gains two optional fields: `entity` (the key the source
places the check on; null leaves it unplaced; absent keeps placement by group and name) and
`alsoEntities` (more entities whose entity view and roll-up include the check; it still lists once
in the report). The storage service sets `entity` to the share key and `alsoEntities` to `vm:<id>`
for a mount, and `entity: null` with `alsoEntities` of the shares on it for a volume. No adapter
changes; the health service uses the fields when present.

## D18. `storage.remount` takes its mount in `params`; the plan target is a `mount` (R3, T011)

The contract names the params `{ host, mountPoint, share }` and the plans API, so the plan request
carries them in `params` and refuses a top-level `host`, `vmid` or `workloadId` for this action
(`refinePlanChange`). The plan target is a new variant `{ kind: "mount", host, mountPoint, share,
name: "<host>:<mountPoint>", vmid }` and the fingerprint
`{ host, mountPoint, share, source, state, targetCounter }` (drift on every field but `state`);
both are in `PLAN_ACTIONS`' union types on the wire. `vmid` is the declared mount's VM or null. The
plan is not destructive: a lazy unmount then mount costs open files, which the preview says in
words, but nothing is lost. The plan card, the plan list and the chat plan block got the minimum
branch for the new target (host and share, no node); phase 5 gives the card its own treatment.

## D19. A remount plan and its drift check read the mount (T011)

Plan time and the pre-claim drift check each probe the declared mount once, through the storage
service's `reprobe`, to capture the source and state. A host the probe cannot read refuses the plan
or the apply with `unreachable` (and any other probe error with `precheck-failed`). Apply runs the
probe's remount, then probes again, and the step succeeds only when the mount reads `ok`; a remount
that ran but left the mount `stale`, `missing` or `read-only` ends `failed`; a re-probe that cannot
read the host ends `unknown`. Each probe also appends a check result, so the health view moves with
the plan.

## D20. An applied remount is a `storage.remount` Timeline event (T011)

`apply_change.outcome` entries whose target is a mount map to kind `storage.remount` (summary
"Remounted <mount point> on <host>: <outcome>", entity the share) instead of `change.applied`; the
proposal and approval entries keep `plan.proposed` and `plan.approved` on the share's entity. The
audit source's kind list and its `kinds` filter treat the two as separate kinds.

## D21. A mount no probe has read yet is listed `unreachable` (T010)

A declared mount before its first probe appears on its share with state `unreachable` and the
current time; it gives no check result, so the check is silent until a probe reads it.

## D22. Inbox items can carry a body; the fingerprint of `storage.will-fill` (T012)

The contract gives the item "body: the chart block". The Inbox item had no body, so the domain item
and the wire item gain an optional `body: { kind: "chart", chart }` (the chart payload of the
display contract); the other kinds set none. The kind reads `CollectContext.storage`, a list of
filling or full subjects with their forecasts that the Inbox service builds from the storage
service (a failing read gives none). The item has no `since` (the fact has no start), the
fingerprint is the state plus the fill month, so a dismissal holds until the state changes or the
fill date moves to another month, and a volume, which has no page, opens the Storage report.

## D23. The golden tool list is in the core until the server wires storage (T011)

`packages/core/test/fixtures/storage-tools.golden.json` pins the four storage tools (name,
description, hints, requirement, input schema) and their place in the agent set. The server-level
`tools/list` goldens do not change: with no storage configured the tools are left out. Phase 4
adds a server golden with storage configured.

## D24. The service's probe status has no wire schema yet (T010)

`StorageService.probes()` returns `MountProbeStatus` (name, kind, remount capability, declared
mounts, reachable, last read, error) for the Settings section, and `list_storage` serves it. The
contracts file has no schema for it; phase 4 adds `mountProbeStatusSchema` with the routes.

## D25. Sampling starts after the first read, and skips unreachable instances (T009, T010)

The service starts its sampling loop when its first poll has finished, and samples only instances
that were read at the last poll, so an outage does not write flat copies of the last good value
that would bend the forecast. VM disk samples need the VM's disk size and a metrics disk percent;
`vmMetrics` is a function option so the composition root can read the health report after the
health service exists (the health service takes the storage check source, so it cannot be built
first).

## D26. The two server `tools/list` goldens change by the `plan_change` tool (T011)

`plan_change`'s `action` enum is the plan-action list, so adding `storage.remount` changes its
input schema in every deployment, storage or not, and its description names the mount action. The
two goldens (`mcp-tools-list.golden.json`, `mcp-tools-list.catalog.golden.json`) were regenerated
with `UPDATE_GOLDEN=1`; nothing else in them moved.

## D27. `IP_STORAGE_FILE` is JSON, not YAML (FR-003, T013)

The contract shows the deployment file as YAML. No YAML parser is a dependency of this repository
(the catalog file made the same call, spec 046), and adding one would touch the lockfile beyond the
workspace links. JSON is YAML 1.2, so the same content written as JSON is valid in both; the loader
reads JSON and `docs/storage.md` says so. A YAML reader can be added later without changing the
schema, which is the contracts package's `storageConfigFileSchema`. The loader also refuses what the
schema cannot: no instance, a duplicate instance, probe or mount, a mount that names an unlisted
probe or instance, `kind: fake` in a file, and an unset credential or key-file variable (by name).

## D28. A probes route and the `mountProbeStatusSchema` wire schema (D24, T013, T014)

Settings lists mount probes (FR-009) and the contract's route table has no route for them. Added
`GET /api/storage/probes` (audit tool `storage.probes`, 404 without storage like the others) answering
`MountProbeStatusView[]`, with `mountProbeStatusSchema` in the contracts, the schema D24 left for
this phase. The other five routes are as the contract has them.

## D29. A near-flat slope no longer breaks the forecast (R5, T008, found in T014)

`forecastOf` computed `new Date(first + reaches * DAY)` without a bound, so a slope close to zero
(the demo's flat `scratch` share, with its ripple) put the crossing past the last representable date
and `toISOString` threw `Invalid time value`, which made every storage read answer 500. A crossing
that is not finite or past `8.64e15` ms now gives no fill date (state `ok`, or `full`); a test in
`storage-forecast.test.ts` pins it.

## D30. The chart builder moves to the contracts (T012, T015)

The `storage.will-fill` Inbox kind built its chart payload inside the core. The Share page and the VM
Overview draw the same chart from a forecast read, and the web app must not import the core's
server code, so the pure builder is now `storageChart` (and `storageBytesText`) in
`packages/contracts/src/storage-chart.ts`; the Inbox kind imports it, unchanged in output.

## D31. Health is built with the domain services, and storage is bound late (T013)

The storage service is a check source of the health service, and reads the health report's host
metrics (VM disk percent) for its samples, so each needs the other. `buildDomainServices` builds
storage first with `vmMetrics: () => health?.report().metrics ?? []` bound after health exists, then
health with `storage.checkSource()` in its `checkSources`, then the gate with `storage`. A deployment
with storage and no health source or runtime still gets a health service (it exists when storage is
configured). `index.ts` and `dev.ts` took their health service from `buildDomainServices` instead of
building a second one; the two were configured identically, so nothing else changes. `AppDeps`
gains `storage?` (tests hand one in, as they do health).

## D32. Remount is offered when any probe can remount (US3.3, T015)

`ClientMountView` does not carry the probe that covers the mount, so the Share page cannot tell which
probe's capability applies. The Remount button shows for a `stale`, `missing` or `read-only` mount
when at least one configured probe reports `remount: true` (read from `GET /api/storage/probes`). A
mount whose own probe cannot remount is refused by the plan with `storage.no_remount` (409), which
the page shows.

## D33. Mount states use the Check family (T015)

No state family exists for a mount's state, and the spec adds only Capacity. A mount is shown as a
Check pill (`ok` up, `stale`, `missing` and `read-only` down, `unreachable` silent) with the mount's
own word as detail, the same mapping the storage check source uses. A share row in the tree carries
a down mount (Check) or its Capacity when filling or full, whichever is more urgent; Capacity `ok`
and `unknown` are never tree flags. `PillSpec` and `TreeFlag` widen to the two families.

## D34. The Share page always shows its four tabs (T015)

The contract lists Overview, Health, Dependencies and Changes, and Dependencies is an empty state
naming TASK-47. The VM and node pages hide a tab with nothing to show; the Share page does not,
because its Health tab is where a stale mount's check is, and an empty Health tab says so itself.

## D35. Demo control ports and how the screenshots were taken (T013, T016)

`IP_STORAGE_CONTROL_PORT` (9504) and `IP_MOUNT_CONTROL_PORT` (9505) are read in `index.ts` like the
runtime's control port, are refused without `IP_STORAGE=fake`, and are published in
`deploy/compose.demo.yaml`. `dev.ts` seeds the history and runs the fake storage but starts no control
port. Screenshots in `/tmp/task43-shots/` come from `dev.js` with `IP_STORAGE=fake`, the fake issuer
and the memory store (README, "Development").

## D36. One poll interval for instances and probes (FR-003, T013)

The storage service has one poll interval for both. The deployment file's per-probe `every` is
therefore not independent: the shortest `every` among the probes sets the interval (60 s when there
is no probe), and instances are read on it too. `probes[].timeout` is per probe.

## D37. The chart block draws a time axis and a legend (TASK-43 fix)

`ChartBlock` placed points by index, so 30 days of samples and a 40-day forecast of two points got
equal-width slots and the forecast looked like a spike. The plot now keys rows on `x`: the epoch
when every point's `t` parses as a date (numeric time-scale axis, equal time is equal width), the
label otherwise (the old category axis). The end-of-line labels collided with each other and the
line, so they are replaced by a legend row above the plot (stroke and dash swatch plus label; no
new tokens). `chartRows` is exported for tests; the payload contract is unchanged. The status line
reads "Fills around <date>" instead of "Fits until about <date>".
