# Implementation Plan: Proxy routes and DNS records from the repo

**Spec**: `spec.md` · **Task**: TASK-62 · **ADR**: 0062 (proxy-routes and dns-records ports, `network` gate family; lane C owns 0060-0069).

## Summary

Two new write ports, `proxy-routes` (traefik-file, fake) and `dns-records` (pihole, fake), fed by a
network-declarations file in the repo. A `network` gate family (`route.sync`, `dns.sync`) previews
a diff, is fingerprinted on live state, and applies only by the operator. Routes and DNS tabs on the
mapped service pages; an Inbox kind for out-of-sync instances; a `network.read` job kind.

## Technical Context

TypeScript on Node. YAML rendering with the `yaml` package already in the tree (spec 056).
The `ssh` transport reuses the host-access configuration and SSH client of spec 048/063 with two
fixed operations (write a file, delete a file) confined to one directory, no shell. Pi-hole v6 API
over `fetch` (session auth, `X-FTL-SID`). New records: `network-sync`, `dns-managed`. Tests: vitest,
two contract suites, a fake Pi-hole HTTP server and a temp directory in tests; redaction test; e2e
on fakes.

## Constitution Check

- [x] I. No site data: instances, hosts, paths are config; placeholders in examples.
- [x] II. Ports and adapters: two new ports, four adapters, contract suites.
- [x] III. Gate writes: every change plan → approve → apply; built against fakes (W3-OC-3).
- [x] IV. Cite or abstain: live state read back after apply; failures named.
- [x] V. Vertical slice.

## Project Structure

```text
packages/contracts/src/network.ts (declarations, routes, records, diffs, views); plans.ts (network target, actions)
packages/core/src/ports/proxy-routes.ts, dns-records.ts; test/contract/*.contract.ts
packages/core/src/app/network/ (declarations, service, gate family, records, job, inbox kind, operations)
packages/proxy-fake/ packages/proxy-traefik-file/ packages/dns-fake/ packages/dns-pihole/
packages/host-ssh (fixed write/delete-file operations in one directory)
apps/server/src/network-wiring.ts, config.ts (IP_NETWORK_FILE, IP_NETWORK)   apps/api/src/api/network.ts
apps/web: Routes tab, DNS records tab, Plan sync, plan diff, evidence body
e2e/network.spec.ts  docs/proxy-routes.md  docs/dns-records.md
```

## Phases

1. Contracts, ports, contract suites, declarations reader. 2. Adapters (fakes, traefik-file with
local and ssh transports, pihole). 3. Core: service, gate family, records, Timeline, Inbox, job,
operations, redaction. 4. Server, config, API, demo. 5. Web. 6. E2E, docs.
