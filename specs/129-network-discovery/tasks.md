# Tasks: network discovery and source-of-truth sync (spec 129)

One task, one PR (TASK-79). The items below are internal breakdown, not PR boundaries.

## Contracts and ports

- [x] T001 Contracts: discovery file schema, views, plan params, device key, timeline kinds, `network-scan` preview (packages/contracts/src/discovery.ts)
- [x] T002 Plan actions `network.scan`, `device.adopt`, `device.ignore` appended last to `PLAN_ACTIONS`; target and fingerprint unions
- [x] T003 Core ports: discovery (`observe`, `scan`), source of truth (`importInventory`), hypervisor `guestNics`, runtime `addresses`
- [x] T004 Contract suites for the discovery and source-of-truth ports; hypervisor guest NICs case

## Core

- [x] T005 Discovery service: merge, known join, adopted/ignored/unknown, ignore until fingerprint changes, forget by days, source-of-truth import
- [x] T006 Gate family: scan (allow list, operator-only apply), adopt (catalog write, conflict refuses), ignore; fingerprints and drift
- [x] T007 Inbox kind `device.unknown`; timeline source; `list_discovered_devices` in the default tool set
- [x] T008 Authorization: `planResourceKey` for the discovery target; record types and startup checks
- [x] T009 Tests: service, gate, operations, authz resources, tool-set and Inbox kind lists

## Adapters

- [x] T010 `discovery-fake` (fake source, fake source of truth, demo data, control port)
- [x] T011 `discovery-nmap` (injected runner, recorded XML fixtures, allow list, max prefix)
- [x] T012 `discovery-pihole` (DHCP leases, session auth, fake server)
- [x] T013 `sot-netbox` (read-only, paged, fixture server)
- [x] T014 Guest NICs on the Proxmox and fake hypervisors

## Server and API

- [x] T015 `IP_DISCOVERY_FILE` and `IP_DISCOVERY=fake` in the configuration, errors naming `docs/discovery.md`
- [x] T016 Discovery wiring; service returned by `buildDomainServices` and passed through `index.ts`, `dev.ts` and `createApp`
- [x] T017 API routes `/api/discovery/*` and `resourceOfPath` / LISTS mapping; plan route target
- [x] T018 Demo control port 9511 and `deploy/compose.demo.yaml`
- [x] T019 MCP goldens regenerated; server tests (config, API walk)

## Web

- [x] T020 `device` entity (Overview), Unadopted tree group, devices list, `APP_PAGE_PATTERNS`
- [x] T021 Inbox evidence body with Adopt (prefilled name, purpose, optional host) and Ignore (optional reason)
- [x] T022 Settings section "Discovery and source of truth" with Scan now and Import now
- [x] T023 Plan card, preview and timeline labels for the new actions and kinds
- [x] T024 Web tests

## Docs and walk

- [x] T025 `docs/discovery.md`, `docs/source-of-truth.md`, `docs/deploy.md` rows
- [x] T026 `e2e/network-discovery.spec.ts` (written; needs the demo stack, not run locally)
- [x] T027 `deviations.md`
