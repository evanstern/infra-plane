# Research: Unified health

## R1. Which monitors first

- **Decision:** Gatus (check source) and Beszel (metrics source), behind two runtime-neutral ports.
- **Rationale:** the reference deployment runs both (its Gatus config groups endpoints by host, one
  endpoint per service, 60 s interval). The operator's rule (ADR-0026): ports and adapters, never
  assume one tool.
- **Alternatives:** Uptime Kuma (no stable read API), Prometheus (a later metrics adapter).

## R2. Ports

- **Check-source port:** `listChecks(deadline) → SourceCheck[]` where a check has a monitor id,
  group, name, kind, interval seconds or null, and its recent results (time, success, duration ms,
  failed condition texts, error text), newest first, at most 50. `capabilities()`: `{ conditions,
  interval, history }`.
- **Metrics-source port:** `listHosts(deadline) → HostSample[]` (`{ id, name, status: up|down|
  paused|unknown, cpuPct, memPct, diskPct, at }`) and, when `capabilities().containers`,
  `listContainers(deadline) → ContainerSample[]` (`{ host, name, cpuPct, memBytes, at }`).
- Both read-only; adapters throw only `PortError` (`Unreachable | Forbidden | Invalid`).
- Recorded in **ADR-0027** (health source ports), written in this card.

## R3. Gatus adapter

- `GET <url>/api/v1/endpoints/statuses?page=N&pageSize=100` until empty. Each item has `key`,
  `group`, `name`, `results[]` (`success`, `timestamp`, `duration` in ns, `conditionResults[]`
  with `condition` and `success`, `errors[]`). Kind from the result's hostname/condition shape
  (`[STATUS]` → http, `[CONNECTED]` → tcp, `[DNS_RCODE]` → dns, else other).
- Interval is not in the status API: estimate it as the median gap of the last results; null with
  fewer than three results.
- Optional bearer token (env var named in configuration) for a protected Gatus.
- The implementer MUST check field names against Gatus's published API docs / source for the
  current major version and record any difference; tests use a fixture server.

## R4. Beszel adapter

- Beszel is PocketBase-based: `POST <url>/api/collections/users/auth-with-password` with an
  identity and password from env vars named in configuration → token; then
  `GET /api/collections/systems/records?perPage=200` (items: `name`, `status`, `info` with `cpu`,
  `mp` memory %, `dp` disk %, `updated`). Containers from `container_stats` when present.
- Same verification and fixture rule as R3. Token cached until a 401, then one re-auth.

## R5. Check state rules

- `down`: the last N results failed (N = Gatus's failure threshold is not exposed; default 2,
  configurable).
- `flapping`: at least 4 state changes in the last 20 results.
- `silent`: no result for more than 3 × interval (or 15 min when the interval is unknown).
- `up`: otherwise. `since` = time of the first result of the current run of that state.
- Runtime container health: `unhealthy` → down, `starting` → up with a note, `healthy` → up.
  A container with no healthcheck has no check (not a finding here).
- VM state: running → up; stopped → down only when a VM is marked "should run" — not known yet, so
  VM state is shown as a fact, not a check, in this card.

## R6. Findings

- `silent` (warning): as R5.
- `never-fails` (warning): no failed result in 30 days of history **and** its only condition is
  reachability (`[CONNECTED] == true` or `[STATUS] == 200` with no body/response-time condition).
  With history shorter than 30 days: not evaluated.
- `misconfigured` (warning): cannot be placed (R7), or every result errors before conditions run
  (DNS failure, malformed URL).
- `disk-pressure`: diskPct ≥ 80 warning, ≥ 90 critical.
- `logs-uncapped` (warning): a workload whose runtime log config reports no max size. The workload
  runtime port gains an optional `logCap: { maxBytes: number | null } | null` on `Workload`
  (Docker: `HostConfig.LogConfig.Config["max-size"]` from inspect; null when the driver is not
  `json-file`/`local`).

## R7. Placement

- Configuration per source: `placement: { group: "host" | "vm" | "ignore", name: "stack" |
  "service" | "workload" | "ignore" }` plus `overrides: { "<group>/<name>": "<entity key>" }`.
- Gatus default: group → runtime host (or VM by name), name → stack on that host if one matches,
  else the host itself. Beszel: system name → runtime host or VM by name.
- `service:` entities do not exist until TASK-46; a name rule of `service` yields an unplaced check
  until then.

## R8. Dependencies

- Check family pills: TASK-98 adds them; if not merged, this card adds the four states exactly as
  additions §1.2 (and TASK-98 then uses them). Coordinate with lane A.
- Inbox kinds: through TASK-98's kind registry; the lane waits for TASK-98 for that phase only.
- Health tab: TASK-97's entity-tab registration.
