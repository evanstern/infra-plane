# Deviations: spec 059 (alerts and silent-failure detectors)

Each entry names what differs from the spec, plan, research, data model or contract, and why.
Those files are unchanged.

## D1. Vendor assumptions to verify against a live product (phase 2)

Written offline from recalled documentation, as spec 045 did. Fixture servers encode these; check
each against the live product before release.

- **Gotify** (`packages/notifier-gotify`): `POST /message`, application token in the
  `X-Gotify-Key` header, JSON `{ title, message, priority, extras }`, answer 200 with `{ id, ... }`.
  `extras["client::display"].contentType = "text/markdown"` and
  `extras["client::notification"].click.url` render markdown and a tap-to-open link. Status
  mapping: 401 and 403 are Forbidden, other 4xx Invalid, 5xx and timeouts Unreachable.
- **Priority by severity** (research R1 names the field, not the values): critical 8, warning 5,
  info 2; a resolved push is sent at 2 whatever the group's severity. The values are this
  adapter's choice, not Gotify's.
- **Alertmanager webhook v4** (`packages/alerts-intake`): `alerts[].status`, `labels`,
  `annotations`, `startsAt`, `fingerprint`. The alert name is `labels.alertname` (required);
  severity is `labels.severity` when it is exactly `critical`, `warning` or `info`, else
  `warning`; summary is `annotations.summary`, else `annotations.description`; the entity hint is
  `labels.entity`. A `startsAt` in year 1 (Alertmanager's "unset") is read as absent.

## D2. Existing test made order-independent (T002)

`packages/contracts/test/runtime.test.ts` asserted that the four `runtime.*` codes are the last
four keys of the error registry ("spec 045 appends after them"). Appending the `alerts.*` codes
(as the contract requires) breaks that position check, not the codes. The test now finds the four
codes by name and checks they stay adjacent and in order.

## D3. Timeline icon labels (T002)

Adding the three timeline kinds required entries in `packages/ui/src/components/ds/timeline-row.tsx`
(`Record<TimelineKind, ...>`) for the workspace to type-check. Icons and labels only ("Alert fired",
"Alert resolved", "Notification sent"); the Timeline source arrives in T014.

## D4. Core port additions beyond research R2 (T003)

- `SourceCheckKind` gains `"detector"` so the detector service can be a `CheckSourcePort` (T012);
  the check-source contract suite accepts it.
- `IntakeSeverity` is exported as a named type; `IntakeAlert` fields are `readonly`.
- The notifier contract suite exports `sampleNotification` for adapter tests.

## D5. Config schema detail not fixed by the contract (T002)

`alertsConfigSchema` adds: per-sender `staleAfter` (spec US1.4 says "its sender's `staleAfter`");
`linkBase` on a notifier (the public origin used in pushed links); route `match` keys `severity`,
`entityPrefix` and `sender` (spec Terms: "by severity, entity prefix, sender"); activity detectors
take `container`, `host` or `entity`, `metric: cpu` and `floorPct`, `window`. Validation also
refuses duplicate names, a route naming an unknown notifier and a heartbeat `token` naming an
unknown sender.

## D6. Store retention for `notification` (T003)

Research R7 says `notification` records are kept 30 days "where supported". Neither store has a
retention mechanism beyond the `retention` capability flag, so no pruning is added in this card;
the record type is stored like `inbox-disposition`.

## D7. Two optional fields on `alert-group` (T008, T009)

The data model lists the group fields without these two, both optional so existing readers are
unaffected: `source: "detector"` marks a group a detector check opened (the Timeline source needs it
to say `system:detectors` fired it), and `resolvedNotifiedAt` records when the resolved push was
queued, so it is sent once even when the group closed in the same millisecond as its opening push.

## D8. `groupWindow` is subsumed by the join rule (T008)

Research R4 joins a new alert to the open group with the same key "opened within `groupWindow`, or
an open group with the same key of any age". The second clause contains the first, so the window
never changes an outcome. Implemented as written (join the open group with the key). `groupWindow`
is still read from configuration and held in the service defaults for a later rule (for example
re-joining a group closed within the window); it is not applied today.

## D9. Timeline actor for alert events (T014)

The contract says `alert.fired` has actor `sender:<name>` or `system:detectors`. The wire `Actor`
schema (ADR-0021) has only operator, agent, anonymous and system, and the Timeline's actor filter
reads those. Events carry `actor: { kind: "system" }` and the summary names the sender ("... from
sender <name>") or the detector check. Group-opening detector checks have no alert record, so the
source reads `alert.fired` and `alert.resolved` for them from the `alert-group` record (see D7).

## D10. How a detector becomes a check (T011, T012)

- The check id is `detectors:<detector name>` (the `SourceCheck.id` is the name; the health service
  prefixes the source), which is what grouping keys on.
- A `silent` evaluation appends no result, so the health service ages the check to `silent` itself
  and the reason is served by `list_detectors` and the settings view. `up` and `down` append a
  result (`down` carries the reason as its failed condition, so the check's `last.message` has it).
- `detectorHealthSource(service, detectors)` returns the `CheckSourceConfig` the composition root
  adds to the health service: `downAfter: 1` (a detector encodes its own window; SC-002 wants one
  evaluation), placement overrides from each detector's `entity`, and `null` when there are no
  detectors, so a deployment without any is unchanged.
- Evaluation is driven by the health poll (each `listChecks` read), at the poll's interval. The
  `evaluateEvery` default is the alert service's loop, not the detectors'. Activity detectors take
  one sample per read; each read adds an unreported (`null`) sample when the source fails, so
  silence is reported rather than stale data.
- Activity subjects: a container (`<host>/<name>`), a host (`host:<name>` or `host`), or an entity
  `workload:<host>/<id>`. Any other entity (a VM, a stack) is silent with a reason.

## D11. Delivery details beyond R5 (T009)

Only an Unreachable answer is retried; Forbidden and Invalid will not change with time and are
recorded once. The queue is memory: a restart drops retries still waiting (the group is already
marked pushed). "Send a test" makes one unretried attempt and records it with reason `test` and
group id `test`.

## D12. Contract for the Inbox kind and web (T017, T018 will read this)

- Inbox item id is `alert.group:<groupId>`; the push links to `/inbox/<encoded item id>` and the
  "Snooze 1 h" button to the same path with `?snooze=1h` (the web page may honour it or not; the
  buttons exist only for notifiers with `actions`).
- Routing respects a snooze or dismissal by reading the `inbox-disposition` record with that item
  id. A dismissal holds only while its `fingerprint` equals `alertGroupFingerprint(group)` (exported
  from core, hash of group id and severity). The `alert.group` kind must use that function as its
  item fingerprint.

## D13. Placement accepts `host:` keys (T007)

R3 validates the payload's entity against `ENTITY_KEY_RE`, which has no `host:` form, but the health
placement does (a runtime host that is not on a VM). A hint is accepted when it matches either, so
an alert can name `host:<name>` and group with that host's checks.

## D14. Intake answer carries the sender's own fingerprint (T010)

`accepted[].fingerprint` is the fingerprint the format produced (what the sender knows), not the
stored `<sender>:<fingerprint>`. `groupId` is empty for a `resolved` payload that matched nothing.

## D15. The `alert.group` kind declares a default group; each item carries its own (T017)

The Inbox kind registry fixes one `group` per kind (spec 034 D6), but the contract puts a critical
group in Cannot wait and a warning or info group in This week. The kind declares `this-week` and
each item sets its own `group` from the severity. Nothing in the Inbox service reads the kind's
`group` beyond the declaration, and the registry test that checks "item group equals kind group"
holds because no fixture there has an alert group.

## D16. The e2e and screenshots read demo state through a control port (T015, T019)

`IP_ALERTS_CONTROL_PORT` (demo compose publishes 9503, only with `IP_ALERTS=fake`) is the demo
control the quickstart asks for in step 5: `POST /heartbeats/<name>/lapse` ages the last ping by
three days and re-evaluates; `POST /heartbeats/<name>/ping` restores it; `GET /notifiers/<name>`
reports `{ sent, attempts }` of a fake notifier so the e2e can count pushes. The dev server
(`dev.ts`) has no control port.

## D17. Wiring choices beyond the plan (T015)

- `buildMonitoring` (apps/server/src/alerts-wiring.ts) replaces `buildHealth` at the three roots.
  Detectors are built inside the health service's construction (a callback receives the metrics
  ports) because the health service takes its check sources at construction. The service is built
  when a detector is declared even with no health source and no runtime.
- A notifier's `linkBase` defaults to `IP_PUBLIC_URL` (the contract leaves it unset, which would
  make every push link a bare path).
- The file is parsed with the `yaml` package (added to apps/server; JSON is valid YAML), and the
  lockfile entry was written by hand because the sandbox cannot run `pnpm install` against this
  lockfile (it is a two-document lockfile that the sandbox's pnpm rejects).
- The demo's activity detector uses a 2-minute window so it is up shortly after start (a 30-minute
  window would leave a silent check, and an Inbox item, for the first half hour).
- `QaAdapterFactories` gains a required `sourceAlerts` (the factories type has no optional keys).

## D18. The machine endpoints (T016)

- Audit entries for intake and heartbeat use `surface: "system"` and actor `system` with the sender
  or detector as `target`; refused bad-token requests are audited too, rate-limited and oversize
  requests are not (they would let a flood grow the audit chain).
- Order of checks: feature absent (404), unknown sender (404), token (401), rate limit (429), size
  (413), JSON (400), format (400). A heartbeat detector with no `token` can never be pinged (401).
- The rate limit is an in-memory sliding window per sender in the API process (60 per minute).
- The test-send answer is 202 `{ outcome, error }`; a failed push is still a 202 (it was
  attempted and recorded).

## D19. CI fixes after the TASK-42 merge

- `e2e/alerts.spec.ts` quickstart 3 sent `"warning"` as the status; it now sends a firing alert of
  severity warning.
- Timeline rows of the alerts source read identically when two events of one kind shared an
  entity and a time to the millisecond (the e2e key is the `datetime` plus the row text). Each
  summary now carries what tells it apart: the alert fingerprint and opening number, the detector
  group key, and for a push the reason, attempt, route and what it was about (the group key, or a
  test). The `at` of each event was already a full-precision ISO time from the record.
