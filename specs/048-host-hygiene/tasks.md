# Tasks: Host hygiene

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-42, spec 048.
Commit each task as `TASK-42 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Port, adapters, config

- [x] T001 Tests: host-facts contracts, host-fake, host-ssh parser fixtures (apt, dnf, with and without sudo), error mapping, read-only script assertion, no secrets in output; config parsing and refusals
- [x] T002 Port, contracts, `packages/host-fake`, `packages/host-ssh`, config (`IP_HYGIENE_HOSTS_FILE`, `IP_HYGIENE=fake`), ADR, `docs/host-hygiene.md`, deploy docs

## Phase 2: Core, job, inbox, operations, API

- [x] T003 Tests: state derivation and staleness, `hygiene.collect` job, retention, inbox kind, operations, API routes
- [x] T004 Record type, `app/hygiene/*`, job kind wiring, inbox kind, operations (MCP golden), API, server wiring, demo compose

## Phase 3: Design system and web

- [ ] T005 Hygiene state family, viewSets, gallery and README; `check-tokens` passes
- [ ] T006 Web tests then build: Health-tab hygiene section (VM, node), Hygiene report host section and key table, evidence body, empty and not-configured states
- [ ] T007 `e2e/hygiene.spec.ts` (not run locally)
- [ ] T008 Screenshots into `specs/048-host-hygiene/screens/`
- [ ] T009 `pnpm check` and record totals
