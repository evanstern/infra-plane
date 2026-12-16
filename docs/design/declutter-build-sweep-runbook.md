# Declutter build sweep — runbook (2026-12-16)

**You (the session reading this) are the ORCHESTRATOR of one lane** below, named in the message
that started your thread. Lane A's orchestrator keeps this file.

**Amended 2026-12-16 16:50Z (operator ask: run the lanes in parallel).** Each lane runs in its own
thread and container, with its own push branch, so lanes build and open PRs at the same time. Lane
A built TASK-166 (lane B) and TASK-185 (lane C) before the split and merges them. A card starts as
soon as the cards it waits on are merged, not when its wave ends. Lane A tells lanes B and D when
TASK-162 and TASK-177 merge, and lane C when TASK-185 merges.

This runbook carries over the per-PR gates and container notes of the product build sweep
(`docs/design/product-build-sweep-2026-12-11-runbook.md` and the wave 2 to 5 runbooks) that it
does not change. This file adds the scope, order, numbers, checkpoints and log.

**Status:** signed off · operator sign-off: Evan, 2026-12-16 15:42Z ("Sign off, merge on green"); ADR-0130 and ADR-0131 accepted

## Read first

1. `docs/design/declutter/PHASES.md`: the outcome table and the rules every card inherits.
2. The phase's decision record in `docs/decisions/task-158-declutter-*.md`, and its mock-up
   `docs/design/declutter/<phase>/round-<n>/index.html`.
3. `docs/design/product/SPEC.md` and `docs/design/product/confirmed/` for anything the record does
   not change.

## State when this runbook was written

- PR 149 (the design pass, TASK-158) is merged (9034fe8a). All 26 build cards are on main, To Do.
- The live-test bug cards TASK-167 to 175 belong to the live-test thread, not to this sweep.
  TASK-172 (a pass or fail per host access test) lands separately; TASK-193 takes its result.
- Merge rule: Evan's standing policy since 2026-12-12 is merge on green. A merge to main
  deploys to production within about 15 minutes.

## Scope and lanes

| Lane                     | Cards, in order                        | Waits on                       |
| ------------------------ | -------------------------------------- | ------------------------------ |
| A. Plans                 | 159, 160, 179, 180, 161, 162, 177, 178 | —                              |
| B. Automation, runbooks  | 166, 182, 181, 163, 164, 165, 183      | 164 on 159 and 162; 183 on 177 |
| C. Estate pages, reports | 185, 186, 188, 187, 189, 190, 191      | —                              |
| D. Settings, incident    | 192 (closes 184), 193, 194             | 194 on 177                     |

**Waves** follow the dependencies. A card starts when the cards it waits on are merged.

1. 159, 166, 185, 186, 190, 192
2. 160, 179, 180, 181, 182, 163, 187, 188, 191, 193
3. 161, 162, 189
4. 177, 164
5. 178, 183, 194, 165

**TASK-184** closes with TASK-192: the Settings decision makes agent keys a section of the Access
tab, and TASK-181 drops the link from the Automation head.

**Not in the sweep:** TASK-167 to 175 (live-test bugs), the context-engines cards, parked cards.

## Numbers

- **Specs:** main reaches 133. Lane A 140 to 149 (140 to 142 used by 159, 166, 185), lane B 150
  to 155, lane C 156 to 162, lane D 163 to 166.
- **ADRs:** ADR-0130 (TASK-162, Approve and run) and ADR-0131 (TASK-165, one approval for a run's
  commands). Both are drafted with this runbook for the operator to accept at sign-off, and each
  lands in its card's PR. A further ADR, if a spec needs one, takes 0132 to 0139.

## Branches and PRs

- Each lane thread may push only to its own `claude/project-thread-*` branch. Each card is built
  on a local branch `task-<n>-wip` in `.worktrees/task-<n>`, cut from `origin/main`, and is pushed
  to the thread branch when its PR's turn comes. After a merge the thread branch restarts from main.
- So each lane has one PR open at a time. Merges are serial across lanes: merge main in, check
  locally, merge on green; no green PR waits behind a red one. In one container at most two
  implementers run at once (three hit the memory limit); use `--concurrency=2` for turbo.
- Each PR: main merged in, `pnpm check` green locally, then push, open, and merge on four green
  checks (`check`, `e2e`, `secrets`, deny-list, plus `clock shift`).

## Tiers, specs and dispatch

- **Specs.** The orchestrator writes each card's spec set (`specs/<n>-<slug>/`: spec, plan, tasks)
  from its decision record and mock-up, in the card's worktree. The records already settle the
  design, so a spec names files, contracts, states and tests; it does not reopen a choice.
- **ADRs** are design work and are written by the orchestrator, like specs.
- **Implementation** goes to `sonnet-implementer` (default tier), one dispatch per card, or one per
  `tasks.md` phase when a card is large. Each card records
  `Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=<id>`; on this host the subagent
  transcript is not readable, so `served=` comes from the implementer's report and the notes say
  so. Escalation to opus is an operator checkpoint, recorded on the card first.
- Every dispatch prompt says: work only in the named worktree; commit per task as
  `TASK-<n> T0xx: …`; never push, rebase or run backlog commands; tests first where behaviour
  changes; screenshot each changed screen at 1440 and 390, light and dark.
- **Screenshots** of each built screen go to `/mnt/project-files/declutter-build/task-<n>/`, and
  the orchestrator compares them with the card's mock-up before the PR.

## Per-PR gates

As in the product build sweep, plus:

- Every JSON view touched shows formatted JSON (two-space indents, braces on their own lines).
- A card that changes a SPEC.md section named in its record amends that section in its PR.
- e2e walks are updated in the same PR when a page's shape changes. No test is skipped.
- `docs/help` notes are updated where they describe a page that changed.
- The card carries its plan, dispatch line, AC ticks and final summary, and is Done, on the
  branch before merge.

## Operator checkpoints

- **DC-OC-1. Sign-off.** This runbook and ADR-0130 and ADR-0131 together. Accepting the ADRs
  flips them to Accepted in their cards' PRs.
- **DC-OC-2. Merges.** Merge on green, serial. Merges pause while the operator or the live-test
  thread says a live session or drill is running, because a merge deploys.
- **DC-OC-3. Open questions.** Where a spec meets a choice its record does not settle, the
  orchestrator asks once by decision card with a recommendation and builds on the recommendation
  meanwhile; a choice that changes an accepted ADR waits for the answer before its PR merges.
- **DC-OC-4. No real host writes.** Everything is built and tested against the demo fakes. Nothing
  in this sweep writes to the real Proxmox host.
- **DC-OC-5. Live tests.** Each merged card adds its check to the live test plan in the thread
  "Plan live testing of new features", to run with the operator.
- **DC-OC-6.** Tier escalation, and any gate that cannot go green without changing behaviour, stop
  the card. The orchestrator reports; it does not skip, disable or loosen a gate.

## Done means

- The 26 cards are Done on main, 25 through one merged PR each and TASK-184 closed with TASK-192.
- ADR-0130 and ADR-0131 are Accepted.
- Every merged card is on the live test plan.

## Execution log

| Lane | Task     | Spec | Status | Dispatches | PR  | Merged | Notes |
| ---- | -------- | ---- | ------ | ---------- | --- | ------ | ----- |
| A    | TASK-159 |      | to do  |            |     |        |       |
