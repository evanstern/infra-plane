# Product build, wave 2: schedules, agents, estate depth, health follow-ons — sweep runbook (2026-12-11)

**You (the session reading this) are the ORCHESTRATOR of one lane** below. The lane is named
in the message that started your thread. Lane A's orchestrator also keeps this file.

This runbook carries over everything in `docs/design/product-build-sweep-2026-12-11-runbook.md`
(wave 1) that it does not change: the source order, lanes and serial merges, tiers and dispatch,
per-PR gates, OC-1, OC-2 and OC-7. Read that file first. This file adds wave 2's scope, order,
checkpoints and log.

**Status:** in progress · operator sign-off: 2026-12-11 (operator, decision card: "Sign off, lanes merge on green")

## State when this runbook was written (2026-12-11)

- **Wave 1, lane A is done:** TASK-101 (#41), 97 (#44), 99 (#47), 98 (#48), 100 (#51).
- **Wave 1 still running:** lane B on TASK-95, then TASK-94; lane C on TASK-45, then TASK-66
  and TASK-46. Wave 2 does not touch those cards.
- **Every wave-2 card is a placeholder.** Its scope and open questions are on the card; the
  spec settles them. The product spec (SPEC.md section 15) adds the rule that each slice ships
  with its state family, inbox item kind, tab or report, Timeline events, registry operations
  and, where the view is new, its assist profile.

## Scope: wave 2

17 tasks in four lanes. A lane starts when its first card's dependencies are merged.

| Lane | Thread                           | Starts               | Order                   |
| ---- | -------------------------------- | -------------------- | ----------------------- |
| A    | this thread                      | now                  | TASK-38, 42, 40, 64, 37 |
| B    | "Build the assistant core"       | after wave-1 TASK-94 | TASK-54, 56, 58         |
| C    | "Build the estate data features" | after wave-1 TASK-46 | TASK-47, 48, 44, 59     |
| D    | new thread                       | after wave-1 TASK-66 | TASK-68, 43, 67, 65     |

Why this order:

- **TASK-38 (scheduler)** and **TASK-54 (agent runtime)** are the two foundations most later
  cards wait on. TASK-38 opens lane A, and TASK-54 opens lane B as soon as lane B is free.
- **Lane A** then takes the cards that need only the scheduler: host hygiene (TASK-42) and
  restore drills (TASK-40, which also needs the merged backup proof). Snapshot delete and the
  risky-action guard (TASK-64) closes the known gap in the VM actions. TASK-37 is a small typing
  card that rides at the end.
- **Lane B** builds the investigator (TASK-56) on the runtime, then the weekly digest
  (TASK-58), which needs the scheduler, the runtime and the Timeline.
- **Lane C** stays on the estate: the dependency map and blast radius (TASK-47), desired vs
  actual (TASK-48), the secret inventory by name (TASK-44), then deploying a stack (TASK-59),
  the first card that writes to a workload host.
- **Lane D** is new. It takes the cards built on the health view: alerts and silent-failure
  detectors (TASK-68), storage health (TASK-43), the log store (TASK-67) and VM console and
  resource views (TASK-65).

Spec numbers: main holds up to 046 once wave 1 is done. Wave 2 blocks: A 047 to 051,
B 052 to 054, C 055 to 058, D 059 to 062.

Out of wave 2 (a wave-3 runbook proposes them): TASK-41 (needs TASK-68), 60 (needs 59),
70 (needs 68), 61, 62, 63, the agent cards 53, 55, 57, 77, platform 71 to 76 and 86 (TASK-102
after 73), knowledge 49 to 52, and 79, 80, 84. Parked cards (78, 81, 82, 83, 85, 87) stay parked.

## Operator checkpoints added by wave 2

- **W2-OC-1. Placeholder questions.** Each card lists open questions. The lane answers what an
  ADR, the product spec or Evan's standing rules already settle. These rules are: never assume
  one runtime or vendor (every integration is a port with pluggable adapters); the Storage port
  takes several adapters and instances. The lane asks the rest once, by decision card, when the
  spec is written. It does not merge until they are answered.
- **W2-OC-2. Vendor and adapter picks.** The first adapter for a new port is the operator's pick:
  the agent runtime (TASK-54 names Hermes), the notifier (TASK-68), the log store (TASK-67) and
  the storage appliance (TASK-43). Each card ships a fake adapter, so CI never needs the real one.
- **W2-OC-3. Writes to real systems.** TASK-64 (snapshot delete), TASK-40 (restore into a
  throwaway target), TASK-43 (remount) and TASK-59 (deploy a stack) all add writes. They are
  built and tested against fakes. Any live run against a real host needs Evan's go-ahead first,
  and so does every write to the real Proxmox host.
- **W2-OC-4. Production.** As in wave 1: nothing deploys to production without Evan's go-ahead.
- **W2-OC-5. Lane D thread.** Starting lane D needs a new thread; the lane A orchestrator asks
  the coordinator for it when TASK-66 merges.

## Done means

- The 17 wave-2 tasks are Done on `main`, each through one merged PR with green CI.
- Each new port has a fake adapter and the operator's pick of a first real adapter (or a
  recorded "fake only for now").
- The execution log has a row per task, and a wave-3 runbook is proposed to the operator.

## Execution log

| Lane | Task    | Spec | Status      | Dispatches                          | PR  | Merged     | Notes                                                                                          |
| ---- | ------- | ---- | ----------- | ----------------------------------- | --- | ---------- | ---------------------------------------------------------------------------------------------- |
| A    | TASK-38 | 047  | merged      | sonnet x7 (3 phases; 4 main merges) | #55 | 2026-12-12 | Card questions answered from ADR-0008/0012/0014; job kinds read or record only                 |
| A    | TASK-42 | 048  | merged      | sonnet x4 (3 phases; main merge)    | #58 | 2026-12-12 | Operator: agentless SSH, report only (TASK-104 patching); ADR-0029                             |
| A    | TASK-40 | 049  | merged      | sonnet x3 (3 phases; main merge)    | #63 | 2026-12-12 | Operator: approve each drill, links down, boot+agent+files; ADR-0040; TASK-105/106             |
| A    | TASK-64 | 050  | merged      | sonnet x2, haiku x1                 | #64 | 2026-12-12 | Operator: rollback + future disk/config risky; clean-up proposed; ADR-0041                     |
| A    | TASK-37 | 051  | PR open     | sonnet x1                           | #66 |            | No operator questions; wire unchanged                                                          |
| B    | TASK-54 | 052  | merged      | (lane B log)                        | #57 | 2026-12-12 | Hermes adapter, Check a VM                                                                     |
| B    | TASK-56 | 053  | merged      | (lane B log)                        | #60 | 2026-12-12 |                                                                                                |
| B    | TASK-58 | 054  | merged      | (lane B log)                        | #62 | 2026-12-12 | Lane B wave 2 complete                                                                         |
| C    | TASK-47 | 055  | merged      | sonnet x2 (phases 1-3, 3b-6)        | #61 | 2026-12-12 | W2-OC-1 answered 2026-12-12 (all four): config-first, sources toggled by IP_DEPENDENCY_SOURCES |
| C    | TASK-48 | 056  | merging     | sonnet x2, haiku x1 (phases 1-5)    | #69 |            | Desired-state port: iac-dir, catalog, fake adapters in a sources file; docs/desired-state.md   |
| C    | TASK-44 | 057  | merging     | sonnet x3 (phases 1-6)              |     |            | Secret-source port: stack-refs, vaultwarden (opt in), fake; names only; docs/secrets.md        |
| C    | TASK-59 | 058  | not started |                                     |     |            |                                                                                                |
| D    | TASK-68 | 059  | merged      | (lane D log)                        | #59 | 2026-12-12 | ADR-0030                                                                                       |
| D    | TASK-43 |      | not started |                                     |     |            |                                                                                                |
| D    | TASK-67 |      | not started |                                     |     |            |                                                                                                |
| D    | TASK-65 |      | not started |                                     |     |            |                                                                                                |
