---

number: 0044
title: Expiry source port, several adapters and several instances, with readings as records
date: 2026-12-12
status: Accepted
tags: [architecture, ports, expiry, certificates, domains, vpn, tunnels]
---

# ADR-0044: Expiry source port, several adapters and several instances, with readings as records

## Context

Nothing should expire by surprise (spec 065, TASK-41). Three kinds of thing expire and live in
three different places: a TLS certificate is read from the server that presents it, a domain's
registration from its registry, and a VPN node key from the VPN provider's control plane. A VPN
provider also knows whether each node is connected, so tunnel health comes from the same read.

The operator's rules apply: never assume one tool or vendor, every integration is a port with
pluggable adapters, and more configuration and more adapters, documented well enough for
AI-guided setup. ADR-0005 requires a port for every external system. ADR-0007 reads state in place;
a registry or a control plane answers only the current value, and the notice windows need the clock,
so the product keeps its own readings. ADR-0043 layers an app overlay over a file baseline. ADR-0030
gave alerts their routes and notifiers, and spec 059's detector registry already turns a failing
condition into a check that reaches them. ADR-0002 keeps site data out of the repository.

Operator answers (2026-12-12): the first VPN source is the Tailscale API, read only (Q-A); renewal
is warn only, a renewal plan is a later card (Q-B); notice is an Inbox item from 30 days out, a push
at 7 days and at expiry, windows configurable per kind (Q-C).

## Decision

1. **One port, several sources.** An `ExpirySourcePort` has an instance `name` and a `kind`, and
   `read(deadline)` returns expiry items (`certificate`, `domain` or `vpn-key`, each with a
   `notAfter`), tunnels (`online`, `lastSeen`) and the subjects it could not read. The composition
   root builds N ports from any mix of adapters; no source is on by assumption.
2. **Read-only toward every source.** A certificate probe sends no request body, an RDAP read and a
   Tailscale read are single GETs. Adapters throw only `PortError` (`Unreachable`, `Forbidden`,
   `NotFound`, `Invalid`, `Unsupported`); a credential, a URL or private key material never appears
   in a message or a return value. A credential is named by an environment variable in the file.
3. **First adapters.** `expiry-fake` (tests and demo, with a control port), `expiry-tls` (peer
   certificate chain; the soonest `notAfter` in the presented chain, naming which certificate),
   `expiry-rdap` (the `expiration` event, registry found through the IANA bootstrap file, no WHOIS)
   and `expiry-tailscale` (`GET /api/v2/tailnet/{tailnet}/devices`). Headscale and WireGuard are
   later adapters behind the same port.
4. **Readings are records.** The `expiry.collect` job kind (effect `read`, seeded on first start,
   default every six hours) reads every source and stores one `expiry-reading` record per run, in a
   ring of 30 slots written with compare-and-set. Views read the newest reading and derive states
   from the clock, so a state moves as time passes with no new read. A source or a subject that
   fails keeps its last row, marked stale with an error word and when it last read well.
5. **States are derived, never stored.** The Expiry family is `valid`, `expiring` (inside the
   notice window) and `expired`; tunnels use the Check family (`up`, `down`, `silent`). An item
   never read shows nothing, not a guess.
6. **Windows are layered.** Per kind, `noticeDays` and `soonDays` (defaults 30 and 7) come from the
   file and are overridable in the app by one `expiry-windows` record, as ADR-0043 layers host
   access: the file is the baseline, the record overrides field by field, and clearing it falls
   back to the file. The write is the operator-only record operation `expiry_windows_set`, with a
   preview, an inverse and an audit entry; a stale version is `expiry.conflict`.
7. **Notice reuses what exists.** Inbox kinds `expiry.upcoming` (When you can), `expiry.expiring`
   (This week), `expiry.expired` and `tunnel.down` (Cannot wait) have no write action. A new
   detector kind `expiry` declares one check per item and threshold (`soon`, `expired`) and per
   tunnel (`down`); each is an unplaced detector check, so each opens its own alert group and the
   alert routes push once per threshold. A renewal brings the checks back up and resolves them.
8. **Configuration is deployment data** (`IP_EXPIRY_FILE`, or `IP_EXPIRY=fake` for the demo, with
   `IP_EXPIRY_CONTROL_PORT` for the fake); the file is schema-checked at start-up and its errors
   name `docs/expiry.md`.

## Consequences

- Adding a source (Headscale, a certificate-transparency reader, a registrar API) is a new adapter
  package and a line in the composition root; no core change.
- The product keeps its own readings, which cost a little storage; the ring bounds them.
- A push repeats only as the alert route's `repeatAfter` says; the once-per-threshold promise holds
  with repeat off, which is how the tests count it.
- Certificate discovery from the catalog and health sources (`discover`) is reserved in the file
  schema and refused until it is built; targets are listed by hand.
- Tests never contact a real host, registry or tailnet: TLS runs against local servers with
  certificates generated at test time, RDAP and Tailscale against recorded fixtures.

## References

- ADR-0005 (ports and adapters), ADR-0007 (query in place), ADR-0009 (gate writes), ADR-0011
  (record ownership), ADR-0022 (capability registry), ADR-0030 (alert routes and notifiers),
  ADR-0032 (several instances), ADR-0043 (configuration layering), ADR-0002 (no site data).
- `specs/065-expiry-watch/spec.md`, `plan.md`, `tasks.md`; `docs/expiry.md`.
