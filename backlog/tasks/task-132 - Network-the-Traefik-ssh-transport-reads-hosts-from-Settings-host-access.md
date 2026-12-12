---
id: TASK-132
title: 'Network: the Traefik ssh transport reads hosts from Settings host access'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T06:56:25Z'
updated_date: '2026-12-12T20:16:13Z'
labels:
  - roadmap
  - slice
dependencies:
  - TASK-62
ordinal: 125000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up of TASK-62 (spec 074 D9). The traefik-file adapter's ssh transport finds its host in the hygiene hosts file (config.hygiene targets in apps/server/src/network-wiring.ts). Since TASK-125 (spec 064) host access is a service that layers the app's Settings records over the hosts file. Switch the lookup to that service so a proxy host added in Settings works without a hosts-file entry and without a restart, keeping the key-by-reference rule. Evan's rule: adapter choices configurable in app and/or config.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 network-wiring resolves a proxy's ssh host through the host access service, per call
- [x] #2 A host added only in Settings works for a route.sync plan and apply against the fake SFTP server in tests
- [x] #3 docs/proxy-routes.md says where the host comes from
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/105-proxy-host-access: host-ssh managed-dir transport takes a per-session target provider (known-hosts lines, lazy key); network-wiring resolves the proxy host through HostAccessService per call with the hygiene account; app.ts passes host access; docs/proxy-routes.md.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 105: the traefik-file ssh transport resolves its host through the host access service on every session (Settings records over the hosts file), as the hygiene account with the key read at use and known-hosts lines or path; a missing host or key fails that proxy's calls only; start-up refuses an ssh proxy without host access. host-ssh createSshManagedDir takes a target provider. Tests: app-record-only host plans and applies against a local SFTP server, changes apply on the next call, redaction. docs/proxy-routes.md updated. Deviations D1-D3.
<!-- SECTION:FINAL_SUMMARY:END -->
