# Feature Specification: Expiry watch: certificates, domains, VPN node keys and tunnels

**Feature Branch**: `claude/project-thread-moenit` (wave-3 runbook, lane A)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-41. "Nothing expires by surprise. The operator sees what expires next and
is notified ahead of time. Scope: TLS certificate and domain expiry watch (H5); VPN node and key
expiry, tunnel health (H6). New ports or adapters: probes for certificates and domains; a VPN
provider adapter."

## Context

Sources, in order of authority: the operator's rules (never assume one tool or vendor; every
integration is a port with pluggable adapters; more configuration and more adapters, documented
well enough for AI-guided setup; configurable in the app and/or by config); `docs/design/product/SPEC.md`
§4 (Expiry family), §6.2 (Inbox kinds `expiring`, `expired`), §7.1 (matrix Expiry column), §7.3
(Expiry report); the additions proposal §1.2 and §1.6 (Expiry family, `expired` on the danger hue,
already built by TASK-101); accepted ADRs 0005, 0007, 0009, 0022, 0030; the wave-3 runbook.

## Operator answers (decision cards, 2026-12-12 05:24Z)

- **Q-A. First VPN source:** the Tailscale API, read only (node key expiry, last seen). Headscale
  and WireGuard come later as more adapters behind the same port.
- **Q-B. Renewal:** warn only. Renewing a certificate by an approved plan is a later card.
- **Q-C. Notice:** an Inbox item from 30 days out (This week from 7), a push through the alert
  routes at 7 days and at expiry; the windows are configurable per kind.

## Decisions this spec makes

- **D1. One port, several sources.** An `ExpirySourcePort` lists *expiry items*: `{ id, kind,
  subject, entity?, notAfter, detail, source }`, kind one of `certificate`, `domain`, `vpn-key`.
  The port also reports *tunnels* (`{ id, subject, entity?, online, lastSeen, source }`) when the
  adapter knows them. Several adapters and several instances run together; no source is on by
  assumption.
- **D2. First adapters.**
  - `tls`: connects to each configured `host:port` (SNI = host), reads the peer certificate's
    `notAfter`, subject and issuer. Never sends a request body. Timeout per probe (default 5 s).
  - `rdap`: reads a domain's `expiration` event over RDAP (HTTPS, the registry's RDAP base found
    through the IANA bootstrap file, overridable per domain). No WHOIS.
  - `tailscale`: reads `GET /api/v2/tailnet/{tailnet}/devices` with a read-only API key named by
    an environment variable; maps `expires` (unless `keyExpiryDisabled`) to a `vpn-key` item and
    `lastSeen`/`connectedToControl` to a tunnel.
  - `fake`: seeded items and tunnels for tests and the demo, with a control port.
- **D3. Where certificate targets come from.** Declared in the config file. Optional discovery,
  switched on per source with `discover: ["catalog", "health"]`: https URLs in the service catalog
  and in health-check sources become probe targets. Off by default.
- **D4. Placement.** An item or tunnel is placed on an estate entity when the config names one
  (`entity: "vm:9001"` or `"service:<name>"`), when discovery found it on one, or when a Tailscale
  device's hostname matches a VM name exactly. Otherwise it is unplaced and shows only on the
  report.
- **D5. Readings are records.** A scheduler job kind `expiry.collect` (effect `read`, default every
  6 hours, seeded on first start) reads every source and stores one `expiry-reading` record per
  run (items, tunnels, per-source errors). Views read the newest reading; 30 readings are kept.
  A source that fails keeps its last items, marked stale with the error and when.
- **D6. States.** Expiry family: `valid`, `expiring` (inside the notice window), `expired`
  (`notAfter` passed). Tunnels use the Check family: `up` when online, `down` when last seen is
  older than `tunnelDownAfterMinutes` (default 30). An item never read shows nothing, not a guess.
- **D7. Windows.** Per kind: `noticeDays` (default 30) and `soonDays` (default 7). Set in the
  config file and overridable in the app (Settings → Expiry), stored as one audited record
  layered over the file as in ADR-0043; operator-only record operation with preview and inverse.
- **D8. Inbox kinds** (group fixed by kind, as built):
  - `expiry.upcoming`: inside `noticeDays`, outside `soonDays` → When you can.
  - `expiry.expiring`: inside `soonDays` → This week.
  - `expiry.expired`: passed → Cannot wait.
  - `tunnel.down` → Cannot wait.
  One item per subject; its kind moves as time passes. No item has a write action (Q-B); the next
  action opens the entity's Health tab or the Expiry report.
- **D9. Push.** A detector kind `expiry` (spec 059 registry) fires for an item entering
  `soonDays` and again on expiry, and for a tunnel going down; it routes through the existing
  alert routes and notifiers. One push per item per threshold; a renewal (new `notAfter`) clears
  it.
- **D10. Surfaces.** The Expiry report (`/estate/reports/expiry`): items and tunnels, soonest
  first, with kind, subject, entity, source, days left and last read. The entity Health tab gains
  an Expiry section. The coverage matrix Expiry column shows the nearest item's state, or "not
  applicable" when the entity has none. The Reports nav link appears when a source is configured.
- **D11. Tools.** `list_expiry` (read; filters kind, entity, within-days) joins the default agent
  tool set when a source is configured. `expiry.windows.set` is operator-only.
- **D12. Config.** `IP_EXPIRY_FILE` (JSON: `sources: [{ adapter, name, ... }]`, `windows`,
  `tunnelDownAfterMinutes`, `collectEvery`), schema-checked at start-up with errors that name
  `docs/expiry.md`. `IP_EXPIRY=fake` for the demo (refused with the file or in production),
  `IP_EXPIRY_CONTROL_PORT` for the fake. Secrets only by env-var name.
- **D13. ADR-0044** records the expiry source port and its adapter set.

## User Scenarios & Testing

### User Story 1: See what expires next (P1)

The operator opens the Expiry report and sees certificates, domains and VPN keys soonest first,
each with days left, source and where it lives. **Test:** with the fake source, the report lists
the seeded items in order; an expired one shows the `expired` pill.

### User Story 2: Be told ahead of time (P1)

A certificate enters its 30-day window: an `expiry.upcoming` item appears under When you can. At 7
days it moves to This week and a push goes through the alert routes; at expiry it moves to Cannot
wait and pushes again. **Test:** advance the fake clock; the Inbox and the fake notifier show
each step once.

### User Story 3: A tunnel goes down (P2)

A Tailscale node has not been seen for 45 minutes: the tunnel shows `down`, a `tunnel.down` item
appears and one push is sent. It clears when the node is seen again.

### User Story 4: Tune the windows (P2)

The operator changes `noticeDays` for domains to 60 in Settings → Expiry; the change is audited
and the next evaluation uses it. The file value is shown as the baseline.

### Edge cases

- A probe that cannot connect, a TLS error, an RDAP 404 or a Tailscale 401: the source's error is
  named on the report; its last items stay, marked stale.
- A certificate chain whose leaf is valid but an intermediate expires sooner: the item uses the
  soonest `notAfter` in the presented chain and says which certificate.
- A device with key expiry disabled: no `vpn-key` item; its tunnel is still watched.
- Two sources report the same subject: both are listed, each with its source.
- Renewal: a later reading with a new `notAfter` moves the item back to `valid` and resolves its
  Inbox item and detector.

## Requirements

- **FR-001** An `ExpirySourcePort` with adapters `tls`, `rdap`, `tailscale` and `fake`; several
  instances run together.
- **FR-002** Readings are collected by the `expiry.collect` job and stored as records; views read
  the newest reading.
- **FR-003** States follow D6; windows follow D7 and are configurable by file and in the app.
- **FR-004** Inbox kinds and groups follow D8; no write action is offered.
- **FR-005** The `expiry` detector kind pushes at `soonDays`, at expiry and on tunnel down, once
  per threshold.
- **FR-006** The Expiry report, the Health tab section and the matrix column follow D10.
- **FR-007** `list_expiry` is a read tool; window changes are operator-only, audited, with
  preview and inverse.
- **FR-008** Config follows D12; no secret value is stored, logged or shown.
- **FR-009** `docs/expiry.md` has a page section per adapter: config keys, a copy-paste example,
  and how to verify it.

## Success Criteria

- **SC-001** With the demo source, every seeded item appears on the report in order and in the
  right Inbox group.
- **SC-002** Each threshold sends exactly one push through the fake notifier.
- **SC-003** A failing source never hides the items of other sources.
- **SC-004** No API key, token or certificate private material appears in any response, record,
  log or audit entry.

## Assumptions

- No live probe, RDAP call or Tailscale call runs in CI or in this build; adapters are tested
  against fixtures and local test servers.
- Certificate renewal is out of scope (Q-B); it gets its own card.
- Domain expiry is read from RDAP only; registrars without RDAP are reported as unreadable.
