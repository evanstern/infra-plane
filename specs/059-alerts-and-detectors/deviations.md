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
