# Research: Alerts and silent-failure detectors (spec 059)

## R1. First adapters (W2-OC-2)

- **Notifier.** The reference deployment already runs Gotify and its uptime monitor pushes to it.
  Gotify: `POST /message` with an application token (header `X-Gotify-Key`), JSON
  `{ title, message, priority, extras }`; `extras["client::display"].contentType = "text/markdown"`
  and `extras["client::notification"].click.url` give markdown and a tap-to-open link. Gotify has
  no action buttons, so capability `actions: false`. ntfy has action buttons (`actions` header,
  `view` action) and is the natural second adapter. Operator pick asked as Q-A; build on Gotify.
- **Intake formats.** `generic` (ours, below) and `alertmanager` (webhook v4:
  `{ version: "4", status, alerts: [{ status, labels, annotations, startsAt, endsAt, fingerprint }] }`)
  cover scripts and anything Prometheus-shaped. Gatus can post to `generic` through its custom
  alert provider (configured by the operator, not by this card).

Generic payload:

```json
{
  "alerts": [
    {
      "id": "disk-full",
      "status": "firing",
      "severity": "critical",
      "name": "Disk almost full",
      "summary": "92% used",
      "entity": "vm:101",
      "labels": { "mount": "/" },
      "startedAt": "2026-12-11T10:00:00Z"
    }
  ]
}
```

`status` is `firing` or `resolved`; `severity` defaults to `warning`; `entity` is optional.

## R2. Ports

```ts
// packages/core/src/ports/alert-intake.ts
interface IntakeAlert { fingerprint: string; name: string; status: "firing" | "resolved";
  severity: "critical" | "warning" | "info"; summary: string | null;
  labels: Record<string, string>; startedAt: Date | null; entityHint: string | null }
interface AlertIntakeFormat { readonly kind: string; parse(body: unknown): IntakeAlert[] }
// throws PortError("Invalid", "<field>: <why>") on a bad payload

// packages/core/src/ports/notifier.ts
interface NotifierCapabilities { actions: boolean; priority: boolean; markdown: boolean }
interface Notification { title: string; body: string; severity: "critical" | "warning" | "info";
  url: string; resolved: boolean; actions: { label: string; url: string }[]; groupId: string }
interface NotifierPort { readonly name: string; readonly kind: string;
  capabilities(): NotifierCapabilities;
  send(n: Notification, deadline: Date): Promise<{ providerId: string | null }> }
// throws PortError Unreachable | Forbidden | Invalid; never a credential in a message
```

Fingerprint: the generic format uses `sender id` = `id` (or a hash of name + sorted labels when
absent); alertmanager uses its `fingerprint`, else hash of sorted labels. The alert service
prefixes the sender name so fingerprints never collide across senders.

## R3. Placement of alerts

Entity from, in order: the payload's `entity` (validated against `ENTITY_KEY_RE`); labels
`vmid` → `vm:<n>`, `instance`/`host` matched through the health service's placement (R7 of spec
045, reused); otherwise none. An unknown entity key is kept as unplaced, never invented.

## R4. Dedupe and grouping

- Open alert with the same fingerprint → update `lastSeen`, `count`, `severity` (latest), summary.
- New firing alert → joins the open group with the same key opened within `groupWindow` of now, or
  an open group with the same key of any age (a group stays open until its last member closes);
  otherwise opens a new group. Key = entity key, or `<sender>/<name>` when unplaced.
- Down checks: each evaluation, every health check in state `down` whose entity has an open group
  is added to `memberChecks`; it leaves when it is no longer down. A down check alone does not open
  a group, except a `detectors` check, which opens one (detectors exist to notify).
- Group severity = max of members (down checks count as `critical`, detector checks as declared,
  default `warning`). Group closes when it has no firing alert and no down member check.

## R5. Routing

Routes in file order; the first match wins; a route with `match: {}` is the default. Notify when:
a group opens; its severity rises above `notifiedSeverity`; `repeatAfter` passed since
`lastNotified` while open and not snoozed or dismissed in the Inbox; it closes and the route has
`sendResolved`. Delivery: up to 4 attempts, backoff 5 s, 30 s, 2 min, deadline 10 s each, in a
background queue; each attempt records a `notification` audit-free record (R7) and the outcome.

## R6. Detectors

Registry `DETECTOR_KINDS` (one module per kind), each `{ kind, schema (zod), evaluate(ctx) → {
state: "up" | "down" | "silent", reason, since } }`.

- `heartbeat { every, grace? }`: last ping time from the `heartbeat` record; down when now >
  last + every + grace; silent ("never pinged") when no ping ever and the detector is older than
  every + grace.
- `activity { container | host, metric: cpu, floorPct, window }`: the detector service keeps an
  in-memory ring of samples per subject from the metrics sources (each evaluation). Down when the
  window is full and every sample is below floor and the runtime says the workload is running;
  silent ("collecting") when the window is not full yet or the metric is absent.
- `freshness { kind, entity, within }`: the newest Timeline event of that kind for that entity
  (timeline service, in place). Down when older than `within`; silent when the source is
  unreachable.

Each detector's check: id `detectors:<name>`, kind `detector`, intervalSec = evaluation interval,
`results` = the last 50 evaluations kept in memory. The health service sees it through the
`CheckSourcePort` as any other source.

Declared vs learned (Q-B): declared. Learned baselines need stored history (ADR-0007 reads in
place), which is a later card.

## R7. Records (ADR-0011)

New record types: `alert`, `alert-group`, `heartbeat` (one per detector, last ping), and
`notification` (one per delivery attempt, kept 30 days by the store's retention where supported).
Memory and Postgres stores get them like `inbox-disposition` (Postgres: generic JSONB table, no
migration beyond the type list if the store is type-generic; check and follow the existing type
registration in `apps/server/src/record-types.ts`).

## R8. Security

Sender tokens and the test-send action: constant-time compare; 401 before parsing; rate limit
60 requests per minute per sender (token bucket, memory). Bodies over 256 KB refused (413). The
intake routes are outside the session middleware (machine callers) but inside the server's audit
(each accepted request audited as actor `sender:<name>`).

## R9. Dependencies

TASK-66 (merged, PR 53): health service, Check family, check.down/check.silent kinds. TASK-98
(merged): Inbox kind registry. TASK-69 (merged): Timeline sources. TASK-38 (scheduler, open in
lane A): not needed; the alert and detector services run their own evaluation loop like the health
poll. TASK-46 (service catalog, open in lane C): detectors are declared in `IP_ALERTS_FILE` now;
reading them from the catalog is a later change once it merges.
