# Product build, wave 5: the platform cards — sweep runbook (2026-12-13)

**You (the session reading this) are the ORCHESTRATOR of one lane** below. The lane is named
in the message that started your thread. Lane A's orchestrator also keeps this file.

This runbook carries over everything in the wave-1 to wave-4 runbooks
(`docs/design/product-build-sweep-2026-12-11-runbook.md` and
`docs/design/product-build-sweep-wave-{2,3,4}-runbook.md`) that it does not change. That
includes the source order, the lanes, tiers and dispatch, the per-PR gates, and W3-OC-1 to
W4-OC-5. Read those first. This file adds wave 5's scope, order, checkpoints and log.

**Status:** signed off · operator sign-off: Evan, 2026-12-13 05:50Z ("Sign off, lanes merge on green")

## State when this runbook was written (2026-12-13, about 04:50Z)

- **Wave 4.** Lanes A, C and D are done:
  - Lane A: TASK-113, 114, 115, 116, 118, 119 and 123 (last PR 131, 09a0fde).
  - Lane C: TASK-107 to 110, 127, 132 and 133; TASK-131 was closed without code.
  - Lane D: TASK-71 and 72, plus TASK-150 (ADR-0102).
- **Lane B** is done too: TASK-117, 120, 121, 122, 124, 126, 146 and 130 (last PR 132, a82a4b8).
- **The context-engines thread** still owns TASK-140 to 144.
- **Merge rule.** Evan's standing policy since 2026-12-12 10:11Z is merge on green. Writes to the
  real Proxmox host still need his approval.

## Scope: wave 5

Wave 4's "Done means" left the platform cards for this runbook. Every one of them except the
small cards is design-first. The lane writes an ADR and puts the choices to Evan by decision
cards, each with a recommendation, then writes the spec. Every choice is a port with adapters,
configurable in the app and by config, with a docs page per adapter (Evan's standing rules).

- **Lane A: assistant and knowledge.**
  1. TASK-149: a knowledge search tool. It reuses TASK-123's document evidence.
  2. TASK-152: configured wikis besides the app docs.
  3. TASK-76: local-model mode.
  4. TASK-86: audit export as OpenTelemetry GenAI spans. The raw change on approval screens is
     already done by TASK-116 and ADR-0080; check that part off against them.
- **Lane B: adoption.**
  1. TASK-74: adopter manifest.
  2. TASK-75: out-of-process adapter plugins. It builds on 74's manifest.
- **Lane C: estate discovery and detection.**
  1. TASK-151: the housekeeping guide names the wrong right. A small bug, so it goes first.
  2. TASK-79: network discovery and source-of-truth sync.
  3. TASK-103: learned activity baselines. The spec settles where metrics history lives.
- **Lane D: views.**
  1. TASK-80: knowledge graph view.
  2. TASK-84: household status page and household view. It uses TASK-71's viewer role.

**Order inside each lane:** as listed.

**Not in the sweep.**

- The context-engines cards (TASK-140 to 144) stay with their thread.
- Parked cards stay parked: 78, 81, 82, 83, 85 and 87.

**Spec numbers.** Main reaches 119, and the context-engines thread may use 083 to 089. Wave 5
blocks:

- A: 120 to 124
- B: 125 to 127
- C: 128 to 131
- D: 132 to 134

**ADR numbers.** Main reaches 0102. Wave 5 blocks:

- A: 0110 to 0114
- B: 0115 to 0119
- C: 0120 to 0124
- D: 0125 to 0129

## Operator checkpoints added by wave 5

- **W5-OC-1. Design-first cards.** For TASK-74, 75, 76, 79, 80, 84, 86 and 103:
  - The lane posts one set of decision cards per task, each with a recommendation.
  - It builds on the recommendations while the cards are open, as in waves 2 to 4.
  - A choice that would supersede an accepted ADR waits for Evan's answer before its PR merges.
- **W5-OC-2. Writes and reach outside the app.**
  - TASK-79: discovery scans the LAN.
  - TASK-75: plugins run third-party code.
  - TASK-76: local models run on a host.
  - TASK-84: a status page is seen by people who are not operators.

  Each of these is built and tested against fakes. A live scan, the first real plugin, a real
  local model host, and exposing the status page all need Evan's go-ahead.
- **W5-OC-3. Merge rule.** Unchanged from W4-OC-4:
  - merge main in and run `pnpm check` locally;
  - ask the other lanes to hold while CI runs (CI now includes the clock-shift job);
  - no green PR waits behind a red one.

## Done means

- The 11 wave-5 tasks are Done on `main`, each through one merged PR with green CI.
- Each design-first task has an accepted ADR with Evan's picks.

## Execution log

| Lane | Task     | Spec | Status | Dispatches | PR  | Merged   | Notes                                                                                              |
| ---- | -------- | ---- | ------ | ---------- | --- | -------- | -------------------------------------------------------------------------------------------------- |
| A    | TASK-149 | 120  | merged | 1 sonnet   | 134 | d0deb507 | knowledge_search + knowledge_fetch (document citations)                                            |
| A    | TASK-152 | 121  | merged | 1 sonnet   | 141 | 90203b66 | IP_WIKIS_FILE + app records, Settings Wikis section                                                |
| A    | TASK-76  | 122  | merged | 1 sonnet   | 142 | c6304480 | ADR-0110 Accepted (picks 22:19Z = recs); providers + roles, localOnly, off-LAN report, judge check |
| A    | TASK-86  | 123  | merged | 1 sonnet   | 144 | 492d4b36 | ADR-0111 Accepted (picks 17:45Z = recs); audit spans + approval guard                              |
| B    | TASK-74  |      | merged |            | 135 | 7e624f17 | adopter manifest (realm), ADR-0115                                                                 |
| B    | TASK-153 |      | merged |            | 137 | d2b0eef8 | §17 Q1 answer: agent run start is a record, ADR-0116 (docs only)                                   |
| B    | TASK-75  | 126  | merged |            | 139 | 2ecee5be | out-of-process adapter plugins, ADR-0117 Accepted                                                  |
| C    | TASK-151 | 128  | merged |            | 133 | f26d438b | housekeeping guide fix                                                                             |
| C    | TASK-79  | 129  | merged |            | 136 | 5a4c50ec | network discovery, ADR-0120                                                                        |
| C    | TASK-103 | 130  | merged |            | 143 | 738f6bc5 | learned baselines, ADR-0121                                                                        |
| D    | TASK-80  | 132  | merged |            | 138 | d28b279e | knowledge graph view                                                                               |
| D    | TASK-84  | 133  | merged |            | 140 | 18f59029 | household status page, ADR-0126; picks 17:43Z = as built; W5-OC-2 prod exposure awaits go-ahead    |

**Wave 5 closed 2026-12-13.** All 11 runbook tasks merged, plus TASK-153 (lane B). ADR-0110 (TASK-76) Accepted 22:19Z on the recommendations. Evan approved the household page in prod and the Hermes run at 22:15Z (run in the live-test thread); the LAN scan still needs his go-ahead.
