# Spec 111: Renew a certificate through an approved plan (TASK-133)

**Status:** ready · **Task:** TASK-133 · **ADR:** ADR-0094 · **Operator pick (2026-12-12 20:52Z):**
"Command over host access"

## Why

The expiry watch (spec 065, TASK-41) warns about TLS certificates but cannot renew one. Proxies
such as Traefik renew their own certificates; renewal by hand is needed when that fails, and for
certificates no proxy owns (tailnet certificates, a service's own cert). Evan picked a renewal port
whose first adapter runs a declared renew command and reload command on a host over SSH, as an
approved plan.

## User stories

1. **Renew from the Inbox (P1).** An `expiry.expiring` or `expiry.expired` item for a TLS
   certificate that a renewal entry covers shows "Renew". It opens a `cert.renew` plan: the host,
   the account, the exact renew and reload commands, and the current expiry. The operator approves;
   the commands run; the expiry watch re-checks that certificate and the result says the new expiry.
2. **Declared, not guessed (P1).** Renewal entries live in a file (`IP_CERT_RENEWAL_FILE`): which
   certificate (the expiry item it matches), which host-access entity and account, the renew argv,
   an optional reload argv and a time budget. A certificate with no entry shows no Renew.
3. **A renewal that did not take is a failure (P1).** When the commands exit 0 but the re-check
   still shows the old expiry, the plan's apply fails with "the certificate still expires <date>".

## Requirements

- **R1. Port.** `cert-renewal` port (`packages/core/src/ports/cert-renewal.ts`), kind `command` |
  `fake` | later `acme`, `traefik`. `targets()` lists configured renewal entries (id, the expiry item
  key it covers, display fields); `preview(id)` returns the steps as text; `renew(id, deadline)`
  runs them and returns `{ steps: { name, exitCode, outputTail }[] }`. Output tails are capped
  (2 KB) and pass through the existing secret redaction. PortError codes as other ports. Contract
  suite.
- **R2. Command adapter.** Runs argv lists (no shell, no interpolation) over SSH through the host
  access service, as the account the entry names (`runbook` or `patch`; reuse the SSH command
  execution that spec 119's `host.command` uses). Reload runs only after renew exits 0. Each command
  has the entry's time budget (default 120 s). Host keys and keys by reference as everywhere else.
- **R3. Config.** `IP_CERT_RENEWAL` = `file` | `fake`; `IP_CERT_RENEWAL_FILE` (JSON, schema-checked
  at start-up, errors name `docs/cert-renewal.md`): entries `{ id, item, host, account, renew,
  reload?, timeoutSec? }`. `item` must name an expiry item key the expiry watch reports (checked
  per call, not at start-up, since expiry items come from probes). `host` must be a host-access
  entity (checked per call; a missing host fails that plan with a clear message).
- **R4. Gate.** Plan action `cert.renew` appended last to `PLAN_ACTIONS`; gate family `cert`;
  operator-only apply; fingerprint on the expiry item's current not-after; preview from the port.
  Apply: run renew (+ reload), then ask the expiry service to re-check that item now, then compare
  not-after. Timeline (`cert.renewed`) and audit entries like other plan actions.
- **R5. Inbox and web.** Expiry items with a matching entry carry the plan action (as other kinds
  offer plans); the expiry page row shows "Renew" too.
- **R6. Fake.** The demo has one renewal entry on a fake expiring certificate; applying moves its
  not-after 90 days out in the fake expiry source (injected clock).
- **R7. Operations.** `list_cert_renewals` (read, default tool set); `plan_change` accepts
  `cert.renew`; goldens regenerated.
- **R8. Docs.** `docs/cert-renewal.md`: entries, examples (certbot, lego, `tailscale cert`) with a
  reload, accounts and rights, verify. `docs/deploy.md` rows; `docs/expiry.md` points to it.

## Success criteria

- **SC1.** Command adapter tests against a local SSH server (reuse host-ssh's test servers): argv
  sent as given, reload only after success, timeout, output capped and redacted.
- **SC2.** Gate tests: plan, operator-only, stale fingerprint refused, renewal that did not move
  not-after fails, success records timeline and audit.
- **SC3.** e2e on the demo: the expiring certificate's Inbox item shows Renew, approve, the item
  leaves the Inbox and the expiry page shows the new date.
- **SC4.** No live run: a renewal on a real host needs Evan's go-ahead (W4-OC-3).

## Out of scope

An ACME client in infra-plane, Traefik-specific renewal, domains and VPN keys, and scheduled
automatic renewal.
