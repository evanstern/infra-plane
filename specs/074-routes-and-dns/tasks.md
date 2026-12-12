# Tasks: Proxy routes and DNS records (spec 074, TASK-62)

**Input**: spec set in this directory. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read the spec set first; do not change it; record deviations in
  `deviations.md` (D1 onward).
- Commit per task as `TASK-62 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- Never contact a real Traefik, Pi-hole, host or repository; tests use a temp directory and a fake
  HTTP server. Placeholders only; no `vm-1NN` strings; build password-like test values at run time
  (gitleaks). Full check (`--continue`, only store-postgres may fail) after the last edit, with
  biome on apps/packages/e2e and on docs (root config); revert the token-check report.

## Phase 1: Contracts, ports, declarations

- [x] T001 contracts network.ts; plans.ts network target and `route.sync`/`dns.sync`; error codes; tests
- [x] T002 Ports `proxy-routes` and `dns-records` with contract suites; ADR-0062
- [x] T003 Declarations reader (strict, YAML or JSON, target resolution R6); tests

## Phase 2: Adapters

- [x] T004 [P] packages/proxy-fake and packages/dns-fake (demo seeds per SC-001)
- [x] T005 packages/proxy-traefik-file: render (R1), atomic write (R2), own-files only; `local` transport; `ssh` transport via fixed write/delete-file operations added to host-ssh (no shell); tests on a temp dir and a fake transport
- [x] T006 packages/dns-pihole: v6 session auth, hosts and CNAME endpoints (R3), managed set (R4); tests on a fake HTTP server

## Phase 3: Core

- [x] T007 Network service (rows, states, fingerprint R5); records `network-sync`, `dns-managed`
- [x] T008 Gate family `network` (previews, fingerprint, operator-only apply, blast radius, read-back); Timeline events
- [x] T009 Inbox kind `network.out-of-sync`; job kind `network.read`; operations `list_routes`, `list_dns_records`, `plan_change` actions; golden tool lists; tests
- [x] T010 Redaction test (FR-009)

## Phase 4: Server and API

- [x] T011 Config `IP_NETWORK_FILE`, `IP_NETWORK=fake`; wiring; routes; demo compose; tests

## Phase 5: Web

- [x] T012 Routes tab and DNS records tab on mapped service pages; Plan sync; diff previews on the plan page and chat plan block; evidence body; tests

## Phase 6: E2E and docs

- [x] T013 e2e/network.spec.ts (quickstart 1 to 4)
- [ ] T014 docs/proxy-routes.md and docs/dns-records.md (keys, example, verify per adapter); README; deploy.md
