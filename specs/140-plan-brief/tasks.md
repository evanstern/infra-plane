# Tasks: The plan brief

## Phase 1: Contract and helpers
- [x] T001 Contract `planBriefSchema` + optional `brief` on `planSchema`; `PlanRecord.brief?`; `PlannedChange.brief` (SC1, SC3)
- [x] T002 `brief-words.ts` helpers with unit tests

## Phase 2: Families
- [x] T003 VM family, snapshot, backup, disk briefs
- [x] T004 Workload, stack, storage, host, housekeeping, cert, network, iac, ext, host.command, discovery briefs
- [x] T005 Drill run and cleanup briefs; temporary VM id chosen at plan time (SC2)

## Phase 3: Serve and test
- [ ] T006 Gate stores the brief; API and MCP `plan_change` serve it
- [ ] T007 All-actions coverage test, older-plan load test; `pnpm check` (SC1, SC3, SC4)
