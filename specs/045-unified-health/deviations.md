# Deviations: Unified health (spec 045)

## Phase 1

- **D1. Registry order test.** `health.bad_entity` is appended after `runtime.unreachable`, so the
  spec 044 test "add four registry codes at the end of the registry" now checks
  `keys.slice(-5, -1)`. The four runtime codes are unchanged and still contiguous.
- **D2. Port naming.** Core port types are `SourceCheck`, `CheckResult`, `SourceCheckKind`,
  `HostSample`, `ContainerSample`, `HostStatus` (in `@infra-plane/core`); the wire has its own
  `CheckKind`, `HostStatus` and so on in `@infra-plane/contracts`. The deadline is a `Date`, as in
  the backup-source port. A deadline already past throws `Unreachable` (contract cases 10 and 7).
  `MAX_CHECK_RESULTS = 50` is exported from the port.
- **D3. Contract suite shape.** Beyond R2, the harnesses take optional `unreachable()` and
  `forbidden()` factories; the fixtures name a passing, a failing and a long-history check (check
  source) and an up host, a not-up host and a container (metrics source).
- **D4. `healthSourceConfigSchema`** (the `IP_HEALTH_SOURCES_FILE` entry from data-model.md) is
  exported from `contracts/src/health.ts` now so phase 4 validates against it; nothing reads it yet.
- **D5. `logCap` semantics.** `Workload.logCap?: { maxBytes: number | null } | null`: absent or null
  means the runtime does not say; `{ maxBytes: null }` means logs have no cap (the R6 finding).
  Docker: `HostConfig.LogConfig` from the inspect; `Type` `json-file` with `Config["max-size"]`
  gives `maxBytes` (null when unset); `Type` `local` with no `max-size` gives 20 000 000 (the
  driver's default rotation); any other driver, or no `HostConfig`, gives null.
  **Assumption A1:** `max-size` is parsed with decimal units (`10m` = 10 000 000), as Docker's
  `go-units` `FromHumanSize` does for the json-file driver. Verify.
  **Assumption A2:** the `local` driver's default of 20 MB when `max-size` is unset. Verify.
- **D6. Docker fixture** gained `HostConfig.LogConfig` on three containers (json-file with
  max-size, json-file without, syslog); the fourth has no `HostConfig`.

## Phase 2

- **D7. Lockfile and tsconfig.** `pnpm install --offline --no-frozen-lockfile` generated the three
  importer entries cleanly. The three packages are in the root `tsconfig.json`.
  `scripts/check-boundaries.mjs` lists them as pure adapters (core only; tests may also import
  vitest) and names them in the core's forbidden list.
- **D8. HTTP client.** Both real adapters use Node's global `fetch` with `AbortSignal.timeout`
  (no dependency), keeping the pure-adapter rule. 401/403 map to `Forbidden`, 5xx and connection
  failures to `Unreachable`, other 4xx and unreadable or wrongly shaped bodies to `Invalid`.
- **D9. health-fake** is one package with two sources and a control endpoint (`startHealthControl`,
  routes under `/health/:source`). Demo data (`createDemoHealth`) uses the runtime-fake host names
  `docker-example-01`/`-02` and the hypervisor-fake VM names `demo-web` (9001) and `demo-db` (9002)
  as check groups and metric host names, plus one unplaceable group `nowhere-example`.

### Gatus field assumptions (health-gatus, fixture from R3 and recall; verify against the current major)

- **G1.** Route `GET /api/v1/endpoints/statuses?page=N&pageSize=M` returns a bare JSON array of
  endpoint statuses (no envelope). `page` and `pageSize` paginate endpoints, not results.
- **G2.** Each item: `key` (string, `<group>_<name>`, `_<name>` without a group), `group` (string,
  empty when none), `name`, `results[]`, `events[]` (ignored).
- **G3.** Each result: `success` (boolean), `timestamp` (RFC 3339 string), `duration` (number,
  nanoseconds), `errors` (string array), `conditionResults[]` with `condition` (string) and
  `success` (boolean); also `status` and `hostname` (not read).
- **G4.** Results arrive oldest first; the adapter sorts newest first itself and keeps 50.
- **G5.** Kind comes from the first condition's prefix: `[STATUS]` http, `[CONNECTED]` tcp,
  `[DNS_RCODE]` dns, else other. (ICMP and TLS checks using `[CONNECTED]` read as tcp.) The
  adapter does not use `hostname` for the kind (R3 mentions it); the condition shape was enough.
- **G6.** Bearer auth is `Authorization: Bearer <token>`; a protected Gatus answers 401. If the
  deployment uses Gatus's own basic auth or an OIDC front, that is outside this adapter.
- **G7.** The walk stops on a short page or a page with nothing new; at most 50 pages.
- **G8.** Gatus's default result retention is 100; the history capability is declared true.

### Beszel / PocketBase field assumptions (metrics-beszel; verify against the current Beszel)

- **B1.** Sign-in: `POST /api/collections/users/auth-with-password` with `{ identity, password }`
  answers `{ token, record }`; wrong credentials answer 400. The token is sent as the raw
  `Authorization: <token>` header (PocketBase accepts it without a `Bearer ` prefix).
- **B2.** `GET /api/collections/systems/records?page&perPage` answers
  `{ page, perPage, totalItems, totalPages, items[] }`. Item fields: `id`, `name`,
  `status` (`up`, `down`, `paused`, `pending`; `pending` and anything else map to `unknown`),
  `info.cpu` (CPU %), `info.mp` (memory %), `info.dp` (disk %), `updated`.
- **B3.** `updated` is PocketBase's `"YYYY-MM-DD HH:MM:SS.mmmZ"`; the adapter swaps the space for
  `T`. An unparseable value falls back to the read time. A system with no `info` has null
  percentages.
- **B4.** Containers (R4: `container_stats`): one record per system and interval type, filtered
  `(system='<id>' && type='1m')`, newest first by `-updated`, first page only. A record has
  `system`, `type`, `updated`, and `stats[]` of `{ n: name, c: cpu %, m: memory in MiB }`. The
  adapter multiplies `m` by 1024 × 1024. Newer Beszel releases may store containers in a
  `containers` collection (one record per container) instead; if so, this adapter needs a second
  path. A 404 on `container_stats` throws `Unsupported` and the capability reads false after that.
- **B5.** A cached token that gets 401 or 403 on a data call is dropped and re-signed once (R4
  says 401; PocketBase list rules can answer 403 for an expired token). A second refusal is
  `Forbidden`.
- **B6.** Percentages are clamped to 100 and negative or non-numeric values read as null.

### Gatus correction (orchestrator verification against Gatus's source)

- **D10. Results paging and auth (supersedes G1, G6, G7).** On `GET /api/v1/endpoints/statuses`,
  `page` and `pageSize` window each endpoint's RESULTS, not the endpoint list, and every call returns
  all endpoints. The adapter makes one request, `page=1&pageSize=<n>` (default 50, option
  `pageSize`), and the endpoint-paging walk is gone. The fixture server now windows results the same
  way (page 1 = newest `pageSize`). Gatus protects its API with basic auth (or OIDC), so the adapter
  takes optional `username` and `password` (Basic header; wins over a bearer) and keeps the optional
  bearer for a fronting proxy. The source config gained `usernameEnv` (with `passwordEnv`) for it.

## Phase 3

- **D11. Entity key grammar without the timeline code.** TASK-69's `domain/timeline.ts` is not on
  this branch, so there is nothing to extend: `health-placement.ts` owns a small parser for
  `vm:<vmid>`, `node:<name>`, `host:<name>`, `stack:<host>/<stack>` and `workload:<host>/<id>` (the
  first two as the timeline's `ENTITY_KEY_RE` has them, the stack and workload keys as spec 044
  data-model names them). `host:<name>` is new here: a runtime host not placed on a VM. A host that
  is placed on a VM is that VM (`vm:<vmid>`), so health rolls up workload, stack, VM. When TASK-69
  merges, its parser should replace this one.
- **D12. `never-fails` reads reachability from the kind.** The check port exposes only the
  conditions that failed, so "its only condition is reachability" (R6) cannot be seen. The rule
  fires for `http` and `tcp` checks (a status or connection first condition) with no failed result
  in at least `neverFailsDays` of history. An http check that also has a body or response-time
  condition is a false positive the port cannot rule out. With 50 results at most, only sparse
  checks (about 14 hours or more apart) can ever span 30 days.
- **D13. Placement semantics.** `group: "host"` tries a runtime host name, then a VM name; `"vm"`
  the reverse; `"ignore"` places nothing from the group. `name: "stack"` and `"workload"` fall back
  to the host or VM itself; `"ignore"` is the host or VM; `"service"` places nothing (no `service:`
  entities yet). Names match case-insensitively. Overrides are keyed `"<group>/<name>"`, or the
  bare name for a check without a group (and the bare system name for metrics); a value that is not
  an entity key is ignored.
- **D14. Rule details.** `silent` wins over `down`, `down` over `flapping`, and a check with no
  result is `silent` with no `since`. `since` for `silent` is the newest result plus the silence
  limit; for `flapping` the oldest result of the 20-result window; for `up` the oldest result of the
  success run after any sub-threshold failures. `flapWindow` (20) and the 15-minute default silence
  are constants, not configuration. Findings are one per kind per check or host, `misconfigured`
  joining both reasons; ids are `<kind>:<check id>`, `disk-pressure:<source>:<host>` and
  `logs-uncapped:<host>/<workload id>`.
- **D15. Health service shape.** Container checks are computed from the runtime inventory on each
  view (source `runtime`, id `runtime:<host>/<workload id>`, `since` null, a single-sample history);
  each runtime host is a named source `runtime:<host>`. A view is computed from last reads on each
  call; an unreachable source is evaluated at its last good read time so its checks do not age into
  `silent`. Container samples from the metrics port are not served (the wire has no field for them).
  Check and metrics sources share one name space. `findingsOnly` empties checks and metrics and
  keeps sources; `state` filters checks only. An entity view keeps all sources. `worstByEntity()` is
  an addition for the tab and tree rendering.
- **D16. Operations gating.** The operations `requires` a `health` port feature `sources`, which
  `portFeatures` sets when `services.health` exists; there is no OR in `requires`. Phase 4 must
  create the health service whenever a health source or a runtime host is configured. The default
  tool set grows from 22 to 24; the server golden (19 tools, no runtime) and the runtime test (22)
  do not change because nothing wires the service yet. `health.bad_entity` joined `GateErrorCode`.
- **D17. source-health.** Items are `report` and `entity/<encoded key>`; an entity item includes
  everything below it. The version of an item is the oldest source read time. Citation links go to
  `/estate/reports/health`. New workspace package with boundary rules like source-runtime.

## Phase 4

- **D18. The health service is built wherever it is needed.** `buildHealth` (health-wiring.ts)
  returns a service when `IP_HEALTH`/`IP_HEALTH_SOURCES_FILE` is set or a runtime inventory is
  given (D16). `createApp` builds one over `deps.runtime` when `deps.health` is absent, so the test
  harness and `buildDomainServices` get it without extra wiring; start-up builds it itself, keeps
  it for `start()` and `stop()`, and hands it to `createApp` and the Q&A sources. With a runtime the
  default MCP tool set is 24 tools (`mcp-runtime.test.ts`); the no-runtime golden stays at 19.
- **D19. `kind: "fake"` is refused in the sources file.** Fake sources exist only through
  `IP_HEALTH=fake`, which is refused in production, so the file cannot smuggle one in. The file also
  refuses a credential variable that is unset (by variable name only), a lone `usernameEnv` or
  `identityEnv` without `passwordEnv`, `tokenEnv`/`usernameEnv` on beszel and `identityEnv` on gatus.
  File-level `overrides` without a `placement` use the default placement (`host`, `stack`).
- **D20. Poll interval.** `IP_HEALTH_POLL_SECONDS` defaults to 60 (the service default), range 5 to
  3600, like the runtime variable.
- **D21. Routes without a service.** `GET /api/health/report` answers the empty report; a
  well-formed key answers an empty entity view with `worst: null`; a malformed key is 400
  `health.bad_entity` either way. The report route also takes `?state=` and `?findingsOnly=true`
  (400 `bad-input` otherwise), matching the operation's input.
- **D22. No health control port.** `startHealthControl` (health-fake) is not wired to an
  `IP_HEALTH_CONTROL_PORT` yet; the e2e card (T018) needs it for quickstart 2, 3 and 6.
- Tests were written first but run green on first execution after the implementation was in place
  (the red run was not captured).

## Phase 5

- **D23. Health tab visibility and placement.** The tab sits after Snapshots on a VM and straight
  after Overview on a node and a stack (SPEC 7.2 puts Health before Changes; Resources is not
  built). Each layout's loader asks `GET /api/health/entities/:key` and lists `health` only when
  the view has a check, a metrics sample or a finding (`hasHealthContent`); a failed read hides the
  tab instead of failing the page. The entity view already includes children, so a VM's tab shows
  its runtime host's stacks' checks.
- **D24. Report filters are client-side.** The report loads once (`getHealthReport()` with no query)
  and the State and Source selects filter the loaded checks in the browser. Findings are not
  filtered: they are problems with the checks themselves. A source filter lists sources that have
  at least one check.
- **D25. Findings need no pill.** Severity (Critical, Warning) is a text label, not a new pill hue
  (token gate); only a check's state wears a Check family pill. A check is opened from a finding
  or the Inbox through `/estate/reports/health#<url-encoded check id>`; each row's element id is
  the check id.
- **D26. Screenshots not captured.** T015's 1440/390 light/dark screenshots need the Docker demo
  stack and a browser; they could not be taken in this environment and are left to the e2e run.
- **D27. Entry point.** The Estate page gets a small "Reports" link row (Backups, Health), since no
  other page linked to either report yet.

## Decisions needed

- Whether T018's demo needs `IP_HEALTH_CONTROL_PORT` wired in `index.ts` (D22) or the e2e drives
  the fake sources some other way.

- Whether the Gatus kind should also use the result's `hostname` shape (G5), and whether a
  `containers` collection path for newer Beszel (B4) is worth a second adapter path now.
- Whether to widen the check-source port with the check's condition texts so `never-fails` can see
  more than reachability (D12).
- Whether `host:<name>` is the right key for a runtime host with no VM, until TASK-46's entity pages
  fix the grammar (D11).

## Phase 6

- **D28. Inbox kinds read the health report through the kind context.** `CollectContext` gains an
  optional `health` (the report, read once per gather); `createInboxService` takes an optional
  `health` service and server start-up and `createApp` pass it. Without a health service the check
  kinds collect nothing. This is the only edit outside the new kind modules and the one-line
  registrations (`kinds.ts`, `types.ts`, `service.ts`).
- **D29. One item per check, no incident grouping.** Incidents do not exist yet (TASK-70), so every
  `down` check is its own `check.down` item (SPEC 6.2 "not in an incident" is vacuously true). A
  check with no page to open (unplaced, or on a runtime host with no VM) opens its row in the
  report instead of a Health tab. A `down` check on the demo's `docker-example-01` host lands on
  the host's VM, so its action opens that VM's Health tab.
- **D30. Evidence body.** `check.down` and `check.silent` register one body
  (`check-history-body.tsx`) that reads the report and lists the check's last ten results; it
  says so when the check has left the report. Registered in `evidence-bodies.ts`.
- **D31. e2e without a control port.** `e2e/health.spec.ts` walks quickstart 2, 3, 4, 6 and 7
  against the demo's built-in states; section 3 walks the check that is already silent
  (`scratch`) instead of silencing one, because D22 (no health control port) stands. The e2e could
  not be run here (it needs the Docker demo stack); it typechecks and lints. `e2e/shell.spec.ts`
  now expects the Health tab on VM 9001.
- **D32. Docs.** `docs/health-sources.md` carries the file format (placeholders only); README gets
  a section and `IP_HEALTH=fake` in the dev recipe; `docs/deploy.md` points to the new page. The
  compose demo already sets `IP_HEALTH=fake`.
