# Spec 140: The plan brief

Card: TASK-159. Decision: `docs/decisions/task-158-declutter-plan-runbook.md` (P1, P2, Q2).
Mock-up: `docs/design/declutter/round-2/index.html` (content in `docs/design/declutter/round-1/src/content.mjs`,
`planFacts`, `sentence`, `planHead`).

## Problem

A plan is shown by its action id (`drill.run`) and raw parameters. In the live test the operator
could not tell which backup a drill would restore (only a long file name) or which temporary VM id
it would use until after Apply.

## What is built

1. **Contract.** `packages/contracts/src/plans.ts` gains `planBriefSchema`:
   - `title`: plain words, no action id ("Restore drill of web-01").
   - `sentence`: one sentence on what will happen.
   - `facts`: 3 to 6 entries of `{ label, value, detail? }`. `value` is words a person uses
     (a backup is its time and size: "Tue 15 Dec, 02:00 · 18.4 GB"). `detail` is the fine print:
     identifiers, file names, volume ids.
   `planSchema` gains `brief: planBriefSchema.optional()` (absent on plans made before this spec).
2. **Built by the gate, never by a model.** `PlannedChange` (`packages/core/src/app/gate-family.ts`)
   gains a required `brief`. Every `ActionFamily` builds it in `plan()` from the plan's own params
   and what the family read while planning. The gate stores it on the `PlanRecord` and `planJson`
   serves it. No LLM call, no free text from a caller.
3. **Every family declares one.** The VM family (gate.ts) and each `gate-*.ts` family: start,
   shutdown, reboot, snapshot create/rollback/delete, backup, disk grow, workload, stack, storage,
   host patch, housekeeping, cert, route/dns (network), iac, ext, host.command, drill run/cleanup,
   discovery (scan, adopt, ignore). A shared helper formats time, size and durations in words.
4. **The drill brief** (AC2) names before approval: the backup by its time and size (file name as
   detail), the temporary VM id the drill will use (chosen at plan time and stored in the plan's
   params, so apply uses the same id; if it is taken at apply, the plan drifts), what it touches
   ("Nothing on <vm>"), how long (the last drill's duration when known), what it leaves.
5. **MCP and chat.** `plan_change` results include the brief, so the assistant can quote it.
6. **Formatted JSON helper.** Not in this card (TASK-160).

## Acceptance

- SC1. `planSchema` carries an optional `brief`; every family's `plan()` returns one, enforced by a
  test that plans one of every `PLAN_ACTIONS` action against the fakes and checks the brief parses
  with 3 to 6 facts and a title that does not contain the action id.
- SC2. A `drill.run` plan's brief names the backup's time and size and the temporary VM id before
  approval; apply uses that same temporary VM id.
- SC3. Plans stored before this change still load and serve (no `brief`).
- SC4. `pnpm check` green; no site values (demo ids only, e.g. 9001, 9901).
