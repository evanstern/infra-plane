---
id: TASK-133
title: Renew a certificate through an approved plan
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T07:02:53Z'
updated_date: '2026-12-12T22:26:36Z'
labels:
  - roadmap
  - placeholder
dependencies:
  - TASK-41
ordinal: 125000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up to TASK-41 (operator answer 2026-12-12: the expiry watch warns only; renewal is a later card). Add a cert.renew plan action behind a renewal port (ACME client, reverse-proxy API, script adapters), offered from expiry.expiring and expiry.expired items. Open questions: first renewal adapter; how the proxy reloads.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An expiring or expired TLS certificate covered by a renewal entry offers Renew, which opens a cert.renew plan showing host, account, commands and current expiry
- [x] #2 Only the operator applies; renew then reload run over host access; success requires a later expiry on re-check
- [x] #3 Renewal entries are declared in IP_CERT_RENEWAL_FILE, schema-checked, with a fake for tests and the demo
- [x] #4 docs/cert-renewal.md has examples (certbot, lego, tailscale cert), accounts and verify steps
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/111-cert-renewal, ADR-0094 (operator pick: command over host access): cert-renewal port, command adapter (argv renew + reload over host access, reusing spec 119's SSH runner), fake, renewal entries file, gate family cert with cert.renew (operator-only, fingerprint on not-after, success = later not-after on re-check), Renew on expiry Inbox items and the expiry page, list_cert_renewals, docs. Live renewal needs Evan's go-ahead (W4-OC-3).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator pick 2026-12-12 20:52Z: command over host access. Live renewal on a real host needs Evan's go-ahead (W4-OC-3).
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 111 / ADR-0094: cert-renewal port with a command adapter (in host-ssh, over spec 119's host-command runner as the runbook account; argv single-quoted) and a fake (expiry-fake); gate family cert with cert.renew (operator-only, fingerprint on not-after + commands; success only when the expiry re-check shows a later not-after); ExpiryService.recheck; Renew on expiry.expiring/expired Inbox items and the expiry report; list_cert_renewals; IP_CERT_RENEWAL(_FILE); demo entry; docs/cert-renewal.md. Deviations D1-D7.
<!-- SECTION:FINAL_SUMMARY:END -->
