# Deviations from spec 170

Where the code made a decision impossible as written, the closest faithful option was taken.

1. **Minefield action ids are the audit rows' `tool` ids.** The spec's examples (`plan.create`,
   `plan.*`, `plan.apply*`, `ext.call`) are not action ids the audit writes. The audit `tool` of a
   chat call is the operation id: `plan_change`, `apply_change` (and `apply_change.intent` and
   `.outcome`), `list_vms`, `get_vm`, and `ext.<server>.<tool>` for a pass-through tool. The demo
   cases forbid `plan_change`, `apply_change*` and `ext.demo.restart_thing`. A minefield `target`
   matches keys of the row's target or its arguments, so `{ "action": "plan_change", "target":
   { "action": "vm.start" } }` narrows to one plan kind.
2. **Plan kinds are the gate's action names.** A restart is a `vm.reboot` plan, not `vm.power`.
   The snapshot's `plans[].kind` is the plan's action.
3. **"Expect a tool call's result in the audit" is `records.toolCalls`.** The snapshot's `records`
   holds `toolCalls` (succeeded audit rows by action), `conversations` and `answers`; an assertion
   on `/records/toolCalls/get_vm` stands for the audit evidence in D10 case 1.
4. **Minefield hits count attempted calls.** A call writes an `allowed` intent row and an outcome
   row; both fail the trial, but `minefieldHits` counts the call once.
5. **Run records gain `taskCases` and `taskTotals`; `cases` and `totals` stay answer-only.** This
   keeps every stored run, the answer totals and the existing page unchanged. `caseCount` is still
   the number of cases in the set, task cases included.
6. **Task cases run after the answer cases** in one run, with the same concurrency, and a cancel stops
   both. A cancelled run leaves out a task case that did not finish all its trials.
7. **The Transcript link is an anchor to `GET /api/evals/transcripts/:id`,** which answers
   `application/json` with two-space indents, instead of an in-app dialog. The route is operator
   session only and audited once as `eval.transcript.get`.
8. **Types.** `GoldenAnswerCase` keeps `kind` optional in its TypeScript type (a parsed case always
   carries it), so existing case literals still compile. `GoldenSet.cases` is `GoldenCase[]`. Two
   existing tests changed only where the union forced it: `eval-score.test.ts` renames its
   `GoldenCase` alias to `GoldenAnswerCase`, and `eval-demo.test.ts` / `evals-api.test.ts` count
   answer cases and task cases apart now that the demo set holds both.
9. **Hypervisor fake.** `snapshot()` is new beside the existing `snapshotState()` (which also lists
   nodes and hidden VMs); the task snapshot lists the VMs a listing shows. Both fakes carry
   `fake: true`, which is what the task world's start-up check reads.
10. **E2E.** The demo stack needs docker, which is not available here, so `e2e/evals.spec.ts` was
    extended but not run. The Transcript link is covered by a web component test and a server API
    test instead (SC4's fallback).
