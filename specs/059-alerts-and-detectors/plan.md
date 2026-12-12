# Implementation Plan: Alerts and silent-failure detectors

**Branch**: `claude/project-thread-7hqide` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

## Summary

Two new ports (alert-intake format, notifier; ADR-0030) with `generic` and `alertmanager` intake
formats, a Gotify notifier (pending Q-A) and a fake notifier; an alert service that stores alerts
and per-entity groups as infra-plane records, dedupes, folds down checks in, and routes to
notifiers through a retrying queue; a detector service with a kind registry (heartbeat, activity,
freshness) exposed to the health service as the `detectors` check source; intake and heartbeat
endpoints; read operations; the `alert.group` Inbox kind; Timeline kinds; the Settings
Notifications section. Decisions: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node. **Dependencies**: none new. **Storage**: record store
(new types `alert`, `alert-group`, `heartbeat`, `notification`). **Testing**: vitest, port contract
suites, fixture servers; e2e in CI. **Project Type**: Turborepo monorepo. **Performance**: intake
p95 under 200 ms with the notifier down. **Constraints**: no site data; credentials from env only;
never contact a real notifier or sender in tests. **Scale**: 500 open alerts, 100 detectors.

## Constitution Check

- [x] I. No site data: senders, notifiers, routes and detectors in a deployment file; placeholders.
- [x] II. Ports and adapters: two new ports with contract suites and fakes; ADR-0030; several
      notifier instances.
- [x] III. Gate writes: no estate writes; records are infra-plane's own; the only outward effect is
      a push; test-send is operator-only and audited.
- [x] IV. Cite or abstain: alert groups are a live context source with read time.
- [x] V. Vertical slice: ports, adapters, core, API, operations, Q&A, web, inbox, timeline, e2e.

## Project Structure

```text
docs/adr/0030-alert-intake-and-notifier-ports.md
docs/alerts.md                                       # IP_ALERTS_FILE format
packages/contracts/src/alerts.ts                     # wire schemas, config schema, codes
packages/contracts/src/timeline.ts                   # + alert.fired, alert.resolved, notification.sent
packages/contracts/src/health.ts                     # + check kind "detector"
packages/core/src/ports/{alert-intake,notifier}.ts
packages/core/src/app/alerts/{service,grouping,routing,delivery,placement}.ts
packages/core/src/app/detectors/{service,kinds,kinds/heartbeat,kinds/activity,kinds/freshness}.ts
packages/core/src/app/operations/alerts.ts
packages/core/src/app/inbox/kinds/alert-group.ts      # + check-down skips grouped checks
packages/core/src/app/timeline-alerts.ts
packages/core/test/contract/{alert-intake,notifier}.contract.ts
packages/alerts-intake/        # generic + alertmanager formats
packages/notifier-fake/        packages/notifier-gotify/
packages/source-alerts/        # live context source
apps/server/src/alerts-wiring.ts, config.ts, record-types.ts
apps/api/src/api/alerts.ts     # intake, heartbeats, reads, test-send
apps/web/...                   # alert.group evidence body, Settings Notifications section
e2e/alerts.spec.ts
```

## Phases

1. ADR-0030, contracts (wire, config, codes, timeline kinds, `detector` check kind), port types,
   contract suites, record types.
2. Adapters: intake formats (generic, alertmanager), notifier-fake, notifier-gotify (fixture server).
3. Core alerts: placement, grouping and dedupe, routing, delivery queue, alert service.
4. Core detectors: registry and three kinds, detector service as a check source; operations;
   timeline source; source-alerts.
5. Server and API: config `IP_ALERTS_FILE` and `IP_ALERTS=fake`, wiring, intake, heartbeat, reads,
   test-send; demo config.
6. Web and Inbox: `alert.group` kind and evidence body, `check.down` skip, Settings Notifications;
   e2e; docs.
