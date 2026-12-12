# Tasks: Executable runbooks

## Phase 1: Core

- [x] T001 Contracts: runbook, cell, run and step views, requests; `runbook.run` timeline kind
- [x] T002 Parser: cells, params, substitution, invalid blocks; tests (SC1)
- [x] T003 `DocumentService.listRunbooks`; `runbook-run` record type
- [x] T004 Run service: start, step, skip, preview and confirm, plan wait, pinning, audit; tests (SC2 to SC5)
- [x] T005 Operations `runbook_*` with the operator-only split; tool-set counts and MCP goldens (SC6)
- [x] T006 Timeline item per finished run

## Phase 2: API, wiring, demo

- [x] T007 `/api/runbooks` routes; wiring in the server; API walk test
- [x] T008 Demo runbook in the fake document source (D10)

## Phase 3: Web, docs, e2e

- [x] T009 Agents Runbooks section; runbook page with step rows, run controls and history; Run dialog (SC7)
- [x] T010 Docs tab on a VM and on a service with Run and `entity` filled
- [x] T011 `docs/runbooks.md`, ADR-0074 (SC9)
- [x] T012 `e2e/runbooks.spec.ts`; the VM tab-order walk gains Docs (SC8)
