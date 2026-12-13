# Tasks: Household status page

## Phase 1: Contracts, authorization, core

- [x] T001 Contracts: household view, status note, catalog `household` block, `household` role, `/status` page (SC1, SC2)
- [x] T002 Authorization: role, resource, Cedar template, `canViewHousehold`, `householdOnly`, `mayList` (SC4)
- [x] T003 `status-note` record, note service, household status service and state mapping (SC1, SC2, SC3)
- [x] T004 `set_status_note` and `clear_status_note`, operator only (SC5)

## Phase 2: API, wiring, demo

- [x] T005 `GET /api/household/status`, note routes, authorization middleware (SC4, SC5)
- [x] T006 Server wiring (`createApp`), demo catalog, demo person and binding, demo note

## Phase 3: Web, docs, tests

- [x] T007 `/status` route, minimal shell, redirect, note control, service form block, user menu (SC6)
- [x] T008 `docs/household-status.md`, `docs/authorization.md`, `docs/service-catalog.md`, ADR-0126 (SC8)
- [x] T009 Unit, authz, API, web tests and `e2e/household-status.spec.ts` (SC7)
