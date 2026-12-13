# Plan: spec 129 (TASK-79)

- **D1.** Ports + contract suites in core: `ports/discovery.ts`, `ports/source-of-truth.ts` (copy
  the shape of `ports/host-housekeeping.ts` and its contract suite).
- **D2.** Hypervisor port: optional `guestNics` capability; Proxmox (VM `netN` config + guest agent
  `network-get-interfaces`, fixture routes) and fake.
- **D3.** Adapters as new packages: `discovery-pihole` (reuse dns-pihole's session code; extract a
  shared client only if it stays small), `discovery-nmap` (injected runner, XML fixtures),
  `sot-netbox` (fixture server), `discovery-fake` + `sot-fake` (or one `discovery-fake` package
  holding both fakes; record the choice). Hypervisor and runtime passive adapters live in core or
  a small package that wraps those ports.
- **D4.** Core `app/discovery/`: observe loop on the health interval, known-device join, records
  (record store, memory + postgres), fingerprint, forget, Inbox item kind `device.unknown`,
  Timeline events, view models, SoT import loop.
- **D5.** Gate family `discovery`: `network.scan`, `device.adopt`, `device.ignore` appended last to
  `PLAN_ACTIONS`; authz mapping (resourceOfPath, planResourceKey); audit kinds.
- **D6.** Server: `IP_DISCOVERY_FILE` schema, `apps/server/src/discovery-wiring.ts`, routes, demo
  (fake + control port), and pass the services through index.ts into createApp (lesson from
  PR 111: a service built in buildDomainServices must also be destructured in index.ts).
- **D7.** Operations: `list_discovered_devices`; plan kinds; MCP goldens.
- **D8.** Web: Settings section, Unadopted tree group, `device` entity kind + Overview tab, Inbox
  evidence with Adopt form and Ignore; APP_PAGE_PATTERNS.
- **D9.** Docs (`docs/discovery.md`, `docs/source-of-truth.md`, `docs/deploy.md` rows); e2e.
