# Plan 140: The plan brief

- `packages/contracts/src/plans.ts`: `planBriefFactSchema`, `planBriefSchema`, `brief` on `planSchema` (optional).
- `packages/core/src/domain/plan.ts`: `brief?` on `PlanRecord`.
- `packages/core/src/app/gate-family.ts`: `brief` required on `PlannedChange`.
- `packages/core/src/app/brief-words.ts` (new): time ("Tue 15 Dec, 02:00" in IP_TIMEZONE as other
  pages do), size (GB/MB, one decimal), duration ("about 12 min") helpers. Unit tested.
- Each family file under `packages/core/src/app/gate*.ts`: build the brief in `plan()`.
- `gate-drill.ts`: allocate the temporary VM id at plan time into params (see how apply picks it
  today and move that choice to plan time; drift if taken).
- `gate.ts`: store `brief` on the record; `planJson` (wherever it lives) serves it.
- MCP `plan_change` output: include `brief` (check apps/mcp and core operations for the plan view).
- Tests: per-family brief tests next to existing family tests; one all-actions coverage test.
