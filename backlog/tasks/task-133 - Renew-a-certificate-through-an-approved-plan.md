---
id: TASK-133
title: Renew a certificate through an approved plan
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T07:02:53Z'
updated_date: '2026-12-12T22:02:17Z'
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/111-cert-renewal, ADR-0094 (operator pick: command over host access): cert-renewal port, command adapter (argv renew + reload over host access, reusing spec 119's SSH runner), fake, renewal entries file, gate family cert with cert.renew (operator-only, fingerprint on not-after, success = later not-after on re-check), Renew on expiry Inbox items and the expiry page, list_cert_renewals, docs. Live renewal needs Evan's go-ahead (W4-OC-3).
<!-- SECTION:PLAN:END -->
