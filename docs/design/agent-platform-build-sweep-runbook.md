# Agent platform build sweep — runbook (2026-12-17)

**You (the session reading this) are the ORCHESTRATOR** of this sweep. One thread runs it.

Builds the cards that ADR-0127 (agent gateway beside the core, eleven layers, three stages) put on
the board: TASK-195 to TASK-214. This runbook carries over the per-PR gates and container notes of
the product build sweep (`docs/design/product-build-sweep-2026-12-11-runbook.md`) and the
declutter build sweep (`docs/design/declutter-build-sweep-runbook.md`) that it does not change.
This file adds the scope, order, numbers, checkpoints and log.

**Status:** signed off · operator sign-off: Evan, 2026-12-17 03:32Z ("Sign off, merge on green"); ADR-0127 accepted

## Read first

1. `docs/adr/0127-agent-gateway-and-layer-map.md`: the target, responsibility map, import rule,
   stages, guard rule and degraded mode. Every card inherits it.
2. The card itself (`backlog task view TASK-<n> --plain`) and its acceptance criteria.
3. The ADRs the card names: ADR-0040 (drill targets) for the sandbox, ADR-0051 (knowledge capture)
   for memory and lessons, ADR-0070 and ADR-0071 for the gateway, ADR-0100 for Cedar, ADR-0101 for
   the credential broker, spec 068 and spec 122 for evals.

## State when this runbook was written

- PR 167 (ADR-0127 and the cards) is merged. The declutter build sweep is finished (PR 176 last).
  All twenty-one cards are To Do on main.
- Merge rule: merge on green (operator's standing policy since 2026-12-12). A merge to main deploys
  to production within about 15 minutes.

## Scope

In the sweep: TASK-195 to TASK-214 (twenty cards).

**Not in the sweep: TASK-215** (gateway as its own container). Its trigger is in ADR-0127 decision
4: the first agent outside infra-plane that uses the gateway as its front door. It stays To Do with
that trigger in its notes, so it is scheduled, not parked.

## Waves

A card starts when every card it depends on is merged, not when its wave ends.

| Wave | Cards                                  | Waits on                                         |
| ---- | -------------------------------------- | ------------------------------------------------ |
| 1    | 195                                    | —                                                |
| 2    | 196, 201, 214                          | 195                                              |
| 3    | 197, 198, 199, 200, 202, 203           | 196 (197–199); 201 (200, 202, 203)               |
| 4    | 204, 205, 206, 207, 210, 211, 213      | 201; 202; 202+203; 199; 199+203                  |
| 5    | 208, 209, 212                          | 207; 199+206                                     |

- **TASK-200** (MCP 2026-07-28) depends on 195 on the board; the sweep also waits on 201, because
  both change the gateway code and 201 moves it.
- **Stage 1 first.** The eval cards (196 to 198) land before the guard and Cedar cards report their
  rates, so TASK-202 AC #4 runs on 196 and 197's harness.

## Numbers

- **Specs:** main reaches 165. This sweep takes 170 to 189, one per card in start order.
- **ADRs:** 0133 Cedar over tool calls (amends ADR-0100 by superseding its action-shape decision,
  TASK-203), 0134 memory wiki (TASK-206), 0135 delegation (TASK-205), 0136 sandbox port
  (TASK-207). 0137 to 0139 spare. The guard has no new ADR: ADR-0127 decision 6 settles it.
- **Docs:** the layer map lives at `docs/architecture/agent-platform-layers.md`. Each port card adds
  its adapter pages under `docs/help/` with config keys, a copy-paste example and how to verify.

## Branches and PRs

- One push branch per repository: `claude/project-thread-e79csf`, so one PR open at a time per
  repository. Each card is built on a local branch `task-<n>-wip` in `.worktrees/task-<n>`, cut
  from `origin/main`, and pushed to the push branch when its PR's turn comes. After a merge the
  push branch restarts from main.
- TASK-214 is built in the akashic repository and opens its PR there, in parallel with the
  infra-plane PRs.
- At most two implementers run at once in one container; turbo runs with `--concurrency=2`.

## Tiers, specs and dispatch

- **Specs and ADRs** are written by the orchestrator in the card's worktree (`specs/<n>-<slug>/`:
  spec, plan, tasks). A spec names files, contracts, states and tests; it does not reopen ADR-0127.
- **Implementation** goes to `sonnet-implementer`, one dispatch per card or one per `tasks.md`
  phase for a large card. Each card records
  `Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=<id>`, with `served=` from the
  implementer's report when the transcript can't be read (the notes say so). Escalation to opus is
  an operator checkpoint, recorded on the card first.
- Dispatch prompts say: work only in the named worktree; commit per task as `TASK-<n> T0xx: …`;
  never push, rebase or run backlog commands; tests first where behaviour changes; every new
  adapter has a fake and a doc page; screenshot each changed screen at 1440 and 390, light and dark.

## Per-PR gates

As in the product build sweep, plus:

- The import rule (ADR-0127 decision 3) is checked in CI from TASK-201 on and never loosened.
- Every new port ships contract tests that the fake and each real adapter run.
- No adapter is on by assumption: each is chosen in config, schema-checked at startup, with errors
  naming its doc page.
- Nothing that reads untrusted text grants a permission (ADR-0127 decision 6). A card that would
  need that stops at DC-OC-6.
- The card carries its plan, dispatch lines, AC ticks and final summary, and is Done, on the branch
  before merge.

## Operator checkpoints

- **AP-OC-1. Sign-off.** This runbook. On sign-off, TASK-195 flips ADR-0127 to Accepted.
- **AP-OC-2. Merges.** Merge on green, serial per repository. Merges pause while the operator or
  the live-test thread says a live session or drill is running, because a merge deploys.
- **AP-OC-3. Memory wiki home** (ADR-0127 open question). Needed before TASK-206's spec.
- **AP-OC-4. Delegation subject token** (ADR-0127 open question). Needed before TASK-205's spec.
  Finding (2026-12-17, Keycloak docs): standard token exchange accepts only subject tokens Keycloak
  issued; an outside token becomes a Keycloak token either by signing in through Keycloak (which
  brokers the existing sign-in) or by the JWT authorization grant, a preview feature since 26.5.
- **AP-OC-5. No real host writes.** Everything is built and tested against fakes. The Proxmox LXC
  sandbox adapter (TASK-207) is run against the real host only with the operator's approval, in a
  live session.
- **AP-OC-6.** Tier escalation, and any gate that can't go green without changing behaviour, stop
  the card. The orchestrator reports; it does not skip, disable or loosen a gate.
- **AP-OC-7. Live tests.** Each merged card's checks go to the live test plan in "Plan live testing
  of new features".
- **AP-OC-8. Open questions** a spec meets that no ADR settles: one decision card with a
  recommendation; building continues on the recommendation, and a choice that changes an accepted
  ADR waits for the answer before its PR merges.

## Done means

- TASK-195 to TASK-214 are Done on main, each through one merged PR (TASK-214 in akashic).
- ADR-0127 and the sweep's new ADRs are Accepted.
- TASK-215 is To Do with its trigger recorded.
- Every merged card is on the live test plan.

## Execution log

| Wave | Task     | Spec | Status | Dispatches | PR  | Merged | Notes                 |
| ---- | -------- | ---- | ------ | ---------- | --- | ------ | --------------------- |
| 1    | TASK-195 | —    | doing  |            |     |        | docs only; no spec    |
