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

## Decisions needed

- Whether the Gatus kind should also use the result's `hostname` shape (G5), and whether a
  `containers` collection path for newer Beszel (B4) is worth a second adapter path now.
