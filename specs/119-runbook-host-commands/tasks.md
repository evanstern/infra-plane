# Tasks: Runbook host-command steps

## Phase 1: Core

- [x] T001 Contracts: host-command schemas, `host.command` plan action, cell and step views, `runbook` account
- [x] T002 `HostCommandPort`, output redaction, gate family `host.command`, `host-command-run` record (SC1, SC2)
- [x] T003 Parser: `infra-plane-sh` cells and quoted substitution (SC3)
- [x] T004 Run service: preview, plan, settle, blocked states (SC4)
- [x] T005 Refusals: `plan_change`, `POST /api/plans`, non-operator actors (SC5)

## Phase 2: Adapters, wiring, demo

- [x] T006 `host-fake` and `host-ssh` command adapters; shared contract suite (SC6)
- [x] T007 `runbook` host access account in the file and app layers
- [x] T008 `IP_RUNBOOK_COMMANDS`, wiring, demo step on VM 9004

## Phase 3: Web, docs, e2e

- [x] T009 Runbook page command steps and output; host access form and column; plan card
- [x] T010 `docs/runbooks.md`, `docs/deploy.md`, `docs/host-hygiene.md`, ADR-0075
- [x] T011 `e2e/runbooks.spec.ts` walks the command step
