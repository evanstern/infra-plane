# Feature Specification: Alert intake, dedupe and routing, plus silent-failure detectors

**Feature Branch**: `claude/project-thread-7hqide` (wave-2 runbook, lane D; wave-1 OC-1)

**Created**: 2026-12-11

**Status**: Draft

**Input**: Backlog TASK-68. "Alerts arrive in one place, are deduplicated and routed to a notifier
with actionable buttons. Services that are up but doing nothing are caught. Scope: alert routing and
dedupe in front of a push notifier (E8); silent-failure detectors (E7). New ports or adapters: an
alert-intake endpoint and a notifier port (for example Gotify or ntfy). Open question: detector
rules per service, declared or learned."

## Context

Sources, in order of authority: the operator's runtime-neutral rule (2026-12-11: never assume one
tool or vendor; every integration is a port with pluggable adapters, several instances allowed);
the decision record `docs/decisions/task-96-product-ia.md`; accepted ADRs (ADR-0005, ADR-0007,
ADR-0009, ADR-0011, ADR-0022, ADR-0026, ADR-0027); `docs/design/product/SPEC.md` §6.2, §6.4, §9,
§12, §15; the wave-2 runbook (W2-OC-1, W2-OC-2).

**Open questions (W2-OC-1, W2-OC-2), asked once by decision card when this spec was written:**

- **Q-A. First notifier adapter.** Recommended: Gotify, which the reference deployment already
  runs and its uptime monitor already pushes to. Until answered the build ships Gotify as
  recommended; the fake ships either way.
- **Q-B. Detector rules: declared or learned.** Recommended: declared now (with defaults), learned
  baselines as a later card. Until answered the build ships declared rules.

**Settled here from evidence (not re-asked):**

- **Actionable buttons.** A push carries a link to the item's evidence view. A notifier that
  supports action buttons (capability `actions`) also gets "Open" and "Snooze 1 h" buttons that are
  links into infra-plane; a push never approves or applies anything (SPEC §6.4: the evidence view
  never approves a plan; ADR-0009: writes go through the gate). So the buttons are links, and the
  write happens in the app.
- **One item per decision.** Alerts on one entity within the group window are one alert group, one
  Inbox item and one push (SPEC §6.2). A down check (TASK-66) on an entity that has an open alert
  group joins that group instead of being a second item.
- **Detectors are checks.** A silent-failure detector is a check whose source is infra-plane
  itself (source `detectors`, kind `detector`). It appears in the Health report and Health tab with
  the Check family, and reaches the Inbox and the notifier through the same path as any down check.
  No new state family (SPEC §9 says none here; Incident is TASK-70's).

Terms:

- **Alert**: one firing condition reported by a sender, identified by its fingerprint.
- **Sender**: anything that posts to the intake endpoint (an uptime monitor, Alertmanager, a
  script, a backup job). Each sender is configured with a name, a format and a token.
- **Intake format**: how a sender's payload is read. A format is an adapter behind the intake port.
- **Alert group**: open alerts on one entity (or, with no entity, one sender and alert name) that
  arrive within the group window. One group is one Inbox item and one notification thread.
- **Notifier**: a push service infra-plane sends to. Several notifiers, and several instances of one
  adapter, can be configured.
- **Route**: a rule that matches alert groups (by severity, entity prefix, sender) and names the
  notifiers to send to.
- **Detector**: a declared rule that says what "doing something" means for one subject: a
  heartbeat, an activity floor, or a freshness window.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Alerts arrive in one place (Priority: P1)

A sender posts an alert to `POST /api/alerts/intake/:sender`. infra-plane reads it with the
sender's format, places it on an entity, and stores it as an open alert. Repeats of the same alert
do not create new ones.

**Independent Test**: With the fake notifier and a generic-format sender, post the same firing
alert three times, then a resolved one: one alert exists, its count is 3, it is resolved, and one
Inbox item appeared and went away.

**Acceptance Scenarios**:

1. **Given** a valid token and payload, **When** posted, **Then** the answer is 202 with the
   alert's fingerprint and group id, and an `alert.fired` Timeline event exists.
2. **Given** the same fingerprint posted again while open, **Then** the alert's count and last-seen
   time update and no new event or notification is made.
3. **Given** a resolved payload for an open fingerprint, **Then** the alert closes, an
   `alert.resolved` event exists, and the group closes when its last alert closes.
4. **Given** an open alert not repeated within its sender's `staleAfter` (default 2 h), **Then** it
   resolves as `stale`, which the event says.
5. **Given** a wrong or missing token, **Then** 401 with `alerts.bad_token` and nothing is stored;
   a malformed payload answers 400 with `alerts.bad_payload` naming the field.

---

### User Story 2 - Dedupe and grouping (Priority: P1)

Several alerts about one problem become one Inbox item and one push.

**Acceptance Scenarios**:

1. **Given** two different alerts placed on the same entity within the group window (default
   5 min), **Then** they form one group and one `alert.group` Inbox item whose evidence lists both.
2. **Given** a down check (TASK-66) on an entity with an open alert group, **Then** the check is a
   member of that group and no separate `check.down` item is shown for it.
3. **Given** alerts on a VM and on a stack running on that VM, **Then** they stay two groups (the
   most specific entity owns an alert, as with checks), and the VM's top flag rolls both up.
4. **Given** an alert that cannot be placed, **Then** it groups by sender and alert name and its
   item says the entity is unknown.

---

### User Story 3 - Routing to a notifier (Priority: P1)

A new group, a group whose severity rises, and (when the route asks) a resolved group are pushed to
the notifiers its route names, with a link to the item.

**Acceptance Scenarios**:

1. **Given** a route `severity: critical → home-phone`, **When** a critical group opens, **Then**
   one push is sent to `home-phone` with the title, the entity, the count and the item's link.
2. **Given** an open group that receives a third alert, **Then** no new push is sent unless the
   group's severity rose or its route's `repeatAfter` has passed.
3. **Given** a notifier that is unreachable, **Then** the delivery is retried with backoff up to
   its limit, each attempt is a `notification.sent` event with its outcome, and the Settings page
   shows the notifier's last delivery as failed. An unreachable notifier never blocks intake.
4. **Given** no route matches, **Then** the default route applies; with no default route nothing
   is pushed and the item still appears in the Inbox.
5. **Given** an item snoozed or dismissed in the Inbox, **Then** no repeat push is sent for it
   until it returns.

---

### User Story 4 - Silent-failure detectors (Priority: P1)

The operator declares, per subject, what "doing something" means. A subject that is up but doing
nothing shows a failing detector check.

**Acceptance Scenarios**:

1. **Heartbeat.** **Given** a detector `heartbeat every 1 h, grace 15 min` and pings at
   `POST /api/alerts/heartbeats/:detector`, **When** no ping arrives for 1 h 15 min, **Then** the
   detector's check is `down` with "No heartbeat since <time>".
2. **Activity.** **Given** a detector "container `media/transcoder` CPU at least 1% over 30 min"
   and a metrics source with containers, **When** every sample in the window is below the floor
   while the container is running, **Then** the check is `down` with "Idle for 30 min (CPU below
   1%)". A stopped container is not "idle"; its runtime state says so.
3. **Freshness.** **Given** a detector "a `backup.run` event for `vm:105` within 26 h", **When**
   the newest such Timeline event is older, **Then** the check is `down` with "No backup.run for
   vm:105 since <time>".
4. **Given** a detector whose data source is missing or unreachable, **Then** its check is
   `silent` with the reason, never `up`.
5. **Given** any failing detector, **Then** it reaches the Inbox and the notifier exactly as a down
   check does (US2, US3).

---

### User Story 5 - Settings, Timeline, agents (Priority: P2)

Settings shows notification routing: each notifier (name, adapter, capabilities, last delivery),
each route, each intake sender (name, format, last alert) and each detector. The Timeline gains
`alert.fired`, `alert.resolved` and `notification.sent` kinds. Read operations list alert groups
and detectors for the assistant and agents.

**Acceptance Scenarios**:

1. **Given** the Settings page, **Then** a "Notifications" section lists notifiers, routes,
   senders and detectors from configuration with no secret shown.
2. **Given** the operator presses "Send a test" on a notifier, **Then** one test push is sent,
   audited with the operator as actor. Agents cannot call it.
3. **Given** the Timeline filtered to kind `alert.fired`, **Then** each fired alert is a row with
   sender, entity and link to its item.

### Edge Cases

- A sender that posts many alerts at once (a storm): intake is bounded (100 alerts per request,
  rate limited per sender); the group window keeps the storm to one item per entity.
- A sender clock far off: alert times use infra-plane's receive time; the sender's own time is kept
  as evidence.
- A server restart: open alerts and groups are records and survive; activity detector sample
  windows are memory and restart empty, so an activity detector reports `silent` ("collecting")
  until its window fills.
- A notifier that accepts but drops a message: out of reach; the delivery records the notifier's
  answer only.
- The same problem reported by the uptime monitor's push and by infra-plane's own poll of it: both
  place on the same entity and join one group.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The core MUST define an **alert-intake format port** (parse a sender payload into
  neutral alerts: fingerprint, name, status firing or resolved, severity, labels, summary, the
  sender's start time, an entity hint) and a **notifier port** (`send` a neutral notification;
  `capabilities()`: `actions`, `priority`, `markdown`). Each port has a shared contract suite.
- **FR-002**: Intake format adapters MUST include `generic` (infra-plane's own JSON) and
  `alertmanager` (the Alertmanager webhook payload), with fixture tests. A notifier adapter for the
  operator's first pick (Q-A; Gotify until answered) MUST be tested against a fixture server, and a
  fake notifier MUST record sends for tests and the demo stack.
- **FR-003**: Senders, notifiers (several, several instances of one adapter), routes and detectors
  MUST come from a deployment file `IP_ALERTS_FILE`, validated at start. Tokens and notifier
  credentials come from environment variables the file names (values in Vaultwarden). No site value
  is committed.
- **FR-004**: An **alert service** in core MUST store alerts and alert groups as infra-plane's own
  records (ADR-0011: new record types `alert` and `alert-group`), dedupe by fingerprint, group by
  entity within the group window, resolve on a resolved payload or after `staleAfter`, and fold
  down checks from the health service into groups.
- **FR-005**: The alert service MUST route group openings, severity rises, repeats after
  `repeatAfter` and (per route) resolutions to the routed notifiers, retrying with backoff, and
  MUST NOT block intake on a notifier.
- **FR-006**: A **detector service** in core MUST evaluate declared detectors of three kinds
  (`heartbeat`, `activity`, `freshness`) through a detector-kind registry, so later cards add kinds
  (TASK-67: log quiet) with one module. It MUST expose its results to the health service as a
  check source named `detectors` with check kind `detector`.
- **FR-007**: Intake and heartbeat endpoints MUST authenticate with the sender's bearer token
  (constant-time compare), be rate limited per sender, and write nothing on a refusal.
- **FR-008**: HTTP routes and read operations (ADR-0022, effect read) MUST serve alert groups (list,
  one), detectors and the notification settings view; all reads audited. "Send a test" is an
  operator-only HTTP action, audited, with no operation for agents.
- **FR-009**: The Inbox MUST gain the `alert.group` kind (Cannot wait for critical, This week for
  warning; pill Check: down; next action "Open the entity's Health tab", or "Open the alert" with no
  entity) through the kind registry, and `check.down` MUST skip checks that are members of a group.
- **FR-010**: The Timeline MUST gain `alert.fired`, `alert.resolved` and `notification.sent` kinds
  from an alerts event source.
- **FR-011**: Settings MUST show the Notifications section (US5). Alert groups are a live context
  source for cited Q&A.
- **FR-012**: Nothing in this card writes to a monitor, a sender or the estate. The only outward
  effect is a push to a configured notifier.

### Key Entities

- **Alert**: fingerprint, sender, name, status (`firing`, `resolved`), resolution (`sender`,
  `stale`) or null, severity (`critical`, `warning`, `info`), labels, summary, entity key or null,
  first seen, last seen, count, the sender's start time, group id.
- **Alert group**: id, key (entity key, or `sender/name`), state (`open`, `closed`), severity (max
  of members), member fingerprints, member check ids, opened, closed, last notified, notified
  severity.
- **Notifier**: name, adapter kind, capabilities, last delivery (time, outcome).
- **Route**: name, match (severities, entity prefixes, senders), notifiers, `repeatAfter`,
  `sendResolved`.
- **Detector**: name, kind, subject (entity key), parameters, and its check (state, since, reason).

## Success Criteria _(mandatory)_

- **SC-001**: One problem reported N times by M senders on one entity yields one Inbox item and one
  push (until severity rises or `repeatAfter` passes).
- **SC-002**: A heartbeat detector fails within one evaluation interval (default 60 s) of its
  deadline.
- **SC-003**: Intake answers within 200 ms at the 95th percentile with the notifier unreachable.
- **SC-004**: Adding ntfy (or any notifier) changes no file outside a new adapter package and the
  composition root; the same for a new intake format.

## Assumptions

- Senders are configured by the operator to post to infra-plane; changing the production uptime
  monitor's alerting is a deployment change that needs the operator's go-ahead (W2-OC-4).
- Incidents (grouping across entities, acknowledge, postmortems) are TASK-70; this card's groups
  are per entity and have no acknowledge beyond the Inbox's snooze and dismiss.
- Learned baselines are a later card if Q-B says so; this card ships declared rules.
- Defaults: group window 5 min, `staleAfter` 2 h, `repeatAfter` 4 h, evaluation every 60 s,
  heartbeat grace 10% of its period (at least 1 min). All are configuration.
- No real notifier is contacted in tests or CI; a live push needs the operator's go-ahead.
