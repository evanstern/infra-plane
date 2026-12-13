---

number: 0094
title: Certificate renewal is a port; the first adapter runs declared commands over host access
date: 2026-12-12
status: Accepted
tags: [architecture, expiry, gate, ports]
---

# ADR-0094: Certificate renewal is a port; the first adapter runs declared commands over host access

## Context

The expiry watch (ADR-0044) warns only. Renewal tools differ per site (certbot, lego, `tailscale
cert`, a proxy's own resolver), and proxies usually renew by themselves (TASK-133). Evan picked, on
2026-12-12, a declared renew command and reload command run over host access as the first adapter.

## Decision

1. A `cert-renewal` port; adapters are chosen in config. The first is `command`: per certificate,
   a renew argv and an optional reload argv, run with no shell on a host-access entity as a named
   account. A fake serves tests and the demo. ACME and proxy-specific adapters can come later.
2. Renewal is plan action `cert.renew` in a `cert` gate family, operator-only, fingerprinted on the
   certificate's current expiry.
3. Success means the expiry watch sees a later expiry after the commands, not only exit code 0.

## Consequences

- No new secret: keys stay in host access by reference.
- Each renewable certificate must be declared; nothing is guessed from the certificate.
- A renewal that runs but does not change the served certificate (a missing reload) shows as failed.
