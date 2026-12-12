---

number: 0030
title: Alert-intake and notifier ports, runtime-neutral, with Gotify first
date: 2026-12-12
status: Accepted
tags: [architecture, ports, alerts, notifier, detectors, gotify]
---

# ADR-0030: Alert-intake and notifier ports, runtime-neutral, with Gotify first

## Context

Alerts come from many senders (an uptime monitor, Alertmanager, scripts, backup jobs) and should
arrive in one place, be deduplicated, grouped per entity and pushed to the operator once, with a
link to the evidence. Services that are up but doing nothing must be caught too (spec 059,
TASK-68). The operator's runtime-neutral rule (2026-12-11) and ADR-0026 and ADR-0027 say the
product never assumes one tool or vendor: every integration is a port with pluggable adapters, and
several instances of one adapter may run side by side. ADR-0005 requires a port for every external
system. ADR-0011 makes infra-plane's own records (alerts, groups, heartbeats, deliveries) its own
to store. ADR-0002 keeps site data out of the repository.

## Decision

1. **Two ports.** An `AlertIntakeFormat` port parses one sender payload into neutral alerts
   (fingerprint, name, status, severity, summary, labels, start time, entity hint). A
   `NotifierPort` sends one neutral notification and declares `capabilities()`: `actions`,
   `priority`, `markdown`. Each has a shared contract suite and a fake.
2. **Neutral nouns.** Alert, alert group, sender, notifier, route, detector. Nothing in the core,
   the API, the operations or the pages names Gotify, Alertmanager or any monitor.
3. **Formats and notifiers are adapters.** `generic` and `alertmanager` are the first intake
   formats (`alerts-intake`); Gotify is the first notifier (`notifier-gotify`), with a fake
   (`notifier-fake`) for tests and the demo stack. ntfy is the natural second notifier. Several
   notifiers, and several instances of one adapter, can be configured.
4. **Errors.** Format parsing throws `PortError("Invalid", "<field>: <why>")`. Notifiers throw
   only `PortError` with `Unreachable`, `Forbidden` or `Invalid`; a credential never appears in a
   message.
5. **Buttons are links.** A push carries a link to the item's evidence view; a notifier with the
   `actions` capability also gets "Open" and "Snooze 1 h" links into infra-plane. A push never
   approves or applies anything (ADR-0009: writes go through the gate in the app).
6. **Detectors are checks.** A silent-failure detector is a check whose source is infra-plane
   itself (source `detectors`, check kind `detector`), exposed through the existing
   `CheckSourcePort` of ADR-0027. It reaches the Inbox and the notifier as any down check does.
7. **Records.** New record types `alert`, `alert-group`, `heartbeat` and `notification`, owned by
   the built-in store (ADR-0011).
8. **Configuration is deployment-side.** Senders, notifiers, routes and detectors come from
   `IP_ALERTS_FILE`, validated at start; tokens and credentials are read from environment variables
   the file names. No site value is committed (ADR-0002).
9. **Intake never blocks on a notifier.** Delivery runs in a background queue with bounded
   retries and backoff.

## Consequences

- Adding ntfy, Alertmanager-compatible variants or another sender format is a new adapter package
  passing the shared contract suite, with no core change.
- A deployment with no `IP_ALERTS_FILE` and not `IP_ALERTS=fake` has no alerts feature at all.
- Adapter field names that cannot be verified offline are recorded in the feature's deviations and
  checked against the live product before release.
- Tests never contact a real notifier or sender.

## References

- ADR-0005 (ports and adapters), ADR-0009 (gate writes), ADR-0011 (record ownership), ADR-0026
  and ADR-0027 (runtime-neutral ports), ADR-0002 (no site data), ADR-0021 (contracts and error
  codes).
- `specs/059-alerts-and-detectors/spec.md`, `research.md` R1 to R9.
