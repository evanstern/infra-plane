# Product build, wave 4: fix what live testing found, Proxmox depth, and the security platform — sweep runbook (2026-12-12)

**You (the session reading this) are the ORCHESTRATOR of one lane** below. The lane is named
in the message that started your thread. Lane A's orchestrator also keeps this file.

This runbook carries over everything in the wave-1, wave-2 and wave-3 runbooks
(`docs/design/product-build-sweep-2026-12-11-runbook.md`,
`docs/design/product-build-sweep-wave-2-runbook.md`,
`docs/design/product-build-sweep-wave-3-runbook.md`) that it does not change. That includes the
source order, the lanes, tiers and dispatch, the per-PR gates, and W3-OC-1 to W3-OC-5. Read those
first. This file adds wave 4's scope, order, checkpoints and log.

**Status:** signed off · operator sign-off: Evan, 2026-12-12 19:59Z ("Sign off, lanes merge on green")

## State when this runbook was written (2026-12-12, about 12:45Z)

- **Wave 3, lanes A, B and C are done.**
  - Lane A: TASK-104, 125, 41, 70, 105 and 106 (PRs 72, 77, 86, 90, 97, 98).
  - Lane B: TASK-52, 51, 50, 49 and 53.
  - Lane C: TASK-60, 62, 61 and 63.
- **Lane D was still running wave 3:** TASK-102 (pass-through tools) and then TASK-55, 57 and 77. It finished at 16:03Z (PR 106, cb75e4a).
- **Other threads, outside the sweep:**
  - live testing has filed bug and UX cards and fixed some backup cards (TASK-112, 129, 134, 145);
  - the context-engines thread has carded TASK-136 to 144.
- **Since 2026-12-12 10:11Z, Evan's standing policy:** PRs merge once their checks are green,
  without asking ("Merge on green. This can be policy until I say otherwise"). Writes to the
  real Proxmox host still need his approval.

## Scope: wave 4

Four lanes. Lanes A to C reuse the wave-3 threads, which are idle. Lane D finishes wave 3 first.

- **Lane A: assistant answers and actions (live-testing bugs).** TASK-113 (citation judge
  with several citations), 114 (retrieval query), 115 (refused plan not explained), 116
  (approval in chat), 118 (capability note beats the tools), 119 (navigate to an address no
  page serves) and 123 (how-to answers from the app's own docs).
- **Lane B: web and operations polish (live-testing bugs).** TASK-117 (panel chip scrolls the
  page), 120 (snooze picker), 121 (Timeline search and rows), 122 (schedules and digest hard to
  find), 124 (audit log filled by polling reads), 130 (proof passed but still "unverified"),
  126 (flaky host-ssh keys) and 146 (no clock time bombs in tests; shifted-clock CI job).
- **Lane C: Proxmox depth.**
  - TASK-107: metrics from rrddata.
  - TASK-108: storage capacity source.
  - TASK-109: coverage from scheduled backup jobs.
  - TASK-110: host housekeeping.
  - TASK-127: compressed VM backups.
  - TASK-131: the drill adapter waits for its config tasks. Check it against TASK-112 first;
    it may already be done.
  - TASK-132: the Traefik ssh transport reads hosts from host access.
  - TASK-133: certificate renewal through a plan.
- **Lane D: the security platform, after its wave-3 tasks.**
  - TASK-71: multi-user authorization, a policy engine for human and agent principals.
  - TASK-72: a secrets broker, with short-lived credentials for actions.

  Both start design-first: an ADR, with the choices put to Evan by decision cards, then the
  spec.

**Order inside each lane:** as listed. Bugs a user hit come before polish, and in lane C
TASK-131 and 132 come first because they are small.

**Not in the sweep:**

- **The context-engines cards (TASK-136 to 144)** stay with the context-engines thread. It owns
  their order and their PRs, under the same merge rule. They are listed here so lanes know about
  them.
- **Platform cards that wait on TASK-71 and 72:** TASK-74 (adopter manifest), 75
  (out-of-process plugins), 76 (local-model mode) and 86 (audit export). Also TASK-79, 80, 84
  and 103. A wave-5 runbook proposes them.
- **Parked cards:** 78, 81, 82, 83, 85 and 87 stay parked.

**Spec numbers.** Wave 3 and the other threads used up to 082, and 082 is used more than once (lane A's
`082-archive-drills`, the context-engines thread and lane D). Wave 4 blocks start at 090, leaving 083
to 089 to the context-engines thread:

- A: 090 to 096
- B: 097 to 104
- C: 105 to 112
- D: 113 to 116 for TASK-71 and 72, and 117 to 119 for its remaining wave-3 tasks (TASK-57, 77)

**ADR numbers.** Wave 4 blocks are:

- A: 0080 to 0084
- B: 0085 to 0089
- C: 0090 to 0099
- D: 0100 to 0109

The context-engines thread picks its own number outside these blocks.

## Operator checkpoints added by wave 4

- **W4-OC-1. Bug cards are fixed to their acceptance criteria.**
  - A fix that would change a decision recorded in an ADR or SPEC.md is asked once, by
    decision card.
  - Everything else follows the card.
- **W4-OC-2. Security platform choices (TASK-71, 72) are Evan's.**
  - The policy language and engine, the principal model, and where short-lived credentials
    come from are decision cards, with a recommendation each.
  - Every choice is a port with adapters, configurable in the app and by config (Evan's
    standing rules).
- **W4-OC-3. Writes to real systems.** TASK-110 (host housekeeping actions), 127 (backup
  settings) and 133 (certificate renewal) add writes. Each is built and tested against fakes.
  A live run on a real host or on Proxmox needs Evan's go-ahead.
- **W4-OC-4. Merge rule.** Evan's standing policy (2026-12-12 10:11Z): merge on green. The
  W3-OC-5 steps still apply:
  - merge `main` in and run `pnpm check` locally before merging;
  - ask the other lanes to hold while CI runs;
  - no green PR waits behind a red one.
- **W4-OC-5. Formatting and clocks.**
  - Run `pnpm exec biome format --write docs/` before every push, because turbo caches the
    root lint.
  - A test with a fixed clock passes that clock to every store and fake it builds, or uses
    the real time. TASK-146 makes CI enforce this.

## Done means

- The 25 wave-4 tasks in lanes A to D are Done on `main`, each through one merged PR with green
  CI.
- Lane D's TASK-71 and 72 each have an accepted ADR with Evan's picks.
- The execution log has a row per task, and a wave-5 runbook is proposed.

## Execution log

| Lane | Task     | Spec | Status      | Dispatches | PR  | Merged   | Notes                                                                                                  |
| ---- | -------- | ---- | ----------- | ---------- | --- | -------- | ------------------------------------------------------------------------------------------------------ |
| A    | TASK-113 | 090  | merged      | 1 sonnet   | 109 | 37b14c58 | shared-claim judging, empty-reply retry, unparsed log                                                  |
| A    | TASK-114 | 091  | merged      | 1 sonnet   | 114 | 5775c34b | entity-aware retrieval; no "no further notes" claims; mustNotContain                                   |
| A    | TASK-115 | 092  | merged      | 1 sonnet   | 117 | 7acb659c | refusal names the page; unique step ids for reused provider call ids                                   |
| A    | TASK-116 | 093  | merged      | 1 sonnet   | 120 | 2a26a6b6 | ADR-0080: approve in chat without opening the raw change; labelled raw params                          |
| A    | TASK-118 | 094  | merged      | 1 sonnet   | 121 | fd443d83 | live:capabilities chunk; rule 11: a note that denies an offered action is out of date                  |
| A    | TASK-119 | 095  | merged      | 1 sonnet   | 123 | 6f3eed68 | APP_PAGE_PATTERNS; navigate refuses unknown pages, takes entity keys; jump to VM by id                 |
| A    | TASK-123 | 096  | PR 131      | 2 sonnet   | 131 | merged   | ADR-0081 Accepted (Evan 2026-12-13): docs/help wiki read through docs_index, docs_search and docs_read |
| B    | TASK-117 |      | merged      |            | 107 | f6ae151  | lane B                                                                                                 |
| B    | TASK-120 |      | merged      |            | 110 | 4d0ed86  | lane B                                                                                                 |
| B    | TASK-121 |      | merged      |            | 112 | 4863468  | lane B                                                                                                 |
| B    | TASK-122 |      | merged      |            | 115 | 21ce6e7  | lane B                                                                                                 |
| B    | TASK-124 |      | merged      |            | 118 | fcda7d9  | lane B; ADR-0085, audit kind                                                                           |
| B    | TASK-130 |      | not started |            |     |          |                                                                                                        |
| B    | TASK-126 |      | merged      |            | 124 | 854d4bb  | lane B; fixed SSH test keys                                                                            |
| B    | TASK-146 |      | not started |            |     |          |                                                                                                        |
| C    | TASK-131 |      | closed      |            |     |          | done by TASK-112 (c8610dc6)                                                                            |
| C    | TASK-132 | 105  | merged      |            | 108 | fe661d5  |                                                                                                        |
| C    | TASK-107 |      | merged      |            | 113 | 09ea2fa  |                                                                                                        |
| C    | TASK-108 |      | merged      |            | 119 | cf6f24a  |                                                                                                        |
| C    | TASK-109 |      | merged      |            | 122 | 71cb78f  |                                                                                                        |
| C    | TASK-110 |      | merged      |            | 125 | 3787ffb  |                                                                                                        |
| C    | TASK-127 |      | merged      |            | 127 | 10f9784  |                                                                                                        |
| C    | TASK-133 |      | merged      |            | 128 | dfc008ca | ADR-0094                                                                                               |
| D    | TASK-71  |      | merged      |            | 126 | 6b7f06e  | authorization, IP_AUTHZ                                                                                |
| D    | TASK-72  |      | merged      |            | 116 | bac5013  | credential broker                                                                                      |
