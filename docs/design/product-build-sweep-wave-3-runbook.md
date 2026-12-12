# Product build, wave 3: operations depth, answer quality, change through the repo, agents and the gateway — sweep runbook (2026-12-12)

**You (the session reading this) are the ORCHESTRATOR of one lane** below. The lane is named
in the message that started your thread. Lane A's orchestrator also keeps this file.

This runbook carries over everything in the wave-1 runbook
(`docs/design/product-build-sweep-2026-12-11-runbook.md`) and the wave-2 runbook
(`docs/design/product-build-sweep-wave-2-runbook.md`) that it does not change: the source order,
lanes, tiers and dispatch, the per-PR gates, OC-1, OC-2, OC-7 and W2-OC-1 to W2-OC-4. Read those
first. This file adds wave 3's scope, order, checkpoints, merge rule and log.

**Status:** in progress · operator sign-off: 2026-12-12 (operator, decision card: "Sign off, lanes merge on green")

## State when this runbook was written (2026-12-12)

- **Wave 2, lanes A and B are done.**
  - Lane A: TASK-38 (#55), 42 (#58), 40 (#63), 64 (#64) and 37 (#66).
  - Lane B: TASK-54 (#57), 56 (#60) and 58 (#62).
- **Wave 2 is still running in lanes C and D.**
  - Lane C: TASK-47 is merged (#61), TASK-48 is PR 69, and TASK-44 and 59 come next.
  - Lane D: TASK-68 is merged (#59), and TASK-43, 67 and 65 come next.
  - Wave 3 does not touch those cards. Lanes C and D start their wave-3 order when their wave 2
    is done.
- **Follow-up cards from wave 2:** TASK-104 (patch a VM through a gated plan), TASK-105 (drill
  database and app checks) and TASK-106 (drills for services and archive backups).

## Scope: wave 3

20 tasks in four lanes (TASK-125, first carded as TASK-113, added to lane A on 2026-12-12). A lane starts when its first card's dependencies are merged.

| Lane | Thread                                    | Starts                     | Order                           |
| ---- | ----------------------------------------- | -------------------------- | ------------------------------- |
| A    | this thread                               | at sign-off                | TASK-104, 125, 41, 70, 105, 106 |
| B    | "Build the assistant core"                | at sign-off                | TASK-52, 51, 50, 49, 53         |
| C    | "Build the estate data features"          | after its wave 2 (TASK-59) | TASK-60, 62, 61, 63             |
| D    | "Build alerts, storage, logs and console" | after its wave 2 (TASK-65) | TASK-73, 102, 55, 57, 77        |

Why this order:

- **Lane A: operations depth on what wave 2 built.**
  - Patching (TASK-104) finishes host hygiene, reusing the host-facts port and the risky-action
    guard.
  - Expiry watch (TASK-41) needs the scheduler and alerts, both merged.
  - Incidents and postmortem drafts (TASK-70) need alerts and the Timeline, both merged.
  - The two drill follow-ups (TASK-105, 106) close out restore drills.
- **Lane B: answer quality and knowledge.**
  - Evals come first (TASK-52), so every later knowledge change is measured against them.
  - Then provenance-typed claims (TASK-51, which needs TASK-52), history as a context source
    (TASK-50) and a second context engine (TASK-49).
  - Knowledge capture (TASK-53) is last. Lane C's TASK-61 and 63 and lane D's TASK-57 wait on
    it.
- **Lane C: change through the repository.**
  - It builds on its own TASK-48 and TASK-59: scheduled drift detection (TASK-60), and proxy
    routes and DNS from the repo (TASK-62).
  - Then come the image update inbox (TASK-61) and provisioning through the IaC runner
    (TASK-63). Both need TASK-53.
- **Lane D: the gateway and more agents.**
  - First the MCP auth gateway (TASK-73) and the pass-through tools behind it (TASK-102).
  - Then more agent-runtime adapters (TASK-55), agent-authored pull requests (TASK-57, which
    needs TASK-53) and executable runbooks (TASK-77).

**Spec numbers.** Wave 2 used up to 062. Wave 3 blocks are:

- A: 063 to 067
- B: 068 to 072
- C: 073 to 076
- D: 077 to 081

**ADR numbers.** Lane A has used 0040 and 0041. Wave 3 blocks are:

- A: 0042 to 0049
- B: 0050 to 0059
- C: 0060 to 0069
- D: 0070 to 0079, after its wave-2 numbers

**Out of wave 3** (a wave-4 runbook proposes them):

- the platform cards: TASK-71 (authorization), 72 (secrets broker), 74 (adopter manifest),
  75 (out-of-process plugins), 76 (local-model mode) and 86 (audit export);
- TASK-79, 80 and 84.

The parked cards (78, 81, 82, 83, 85, 87) stay parked.

## Operator checkpoints added by wave 3

- **W3-OC-1. Placeholder questions.**
  - The lane answers what the specs, ADRs and Evan's standing rules already settle. Never
    assume one runtime or vendor: every integration is a port with pluggable adapters, with
    configuration documented well enough for an AI-guided setup.
  - It asks the rest once, by decision card, when it writes the spec.
- **W3-OC-2. Vendor and adapter picks.** Evan picks each new port's first real adapter. In
  wave 3 these are:
  - the second context engine (TASK-49);
  - the IaC runner (TASK-63);
  - the proxy and DNS providers (TASK-62);
  - the image-update source (TASK-61);
  - the MCP gateway's auth (TASK-73);
  - the next agent runtimes (TASK-55).

  Each ships a fake adapter, so CI never needs the real one.
- **W3-OC-3. Writes to real systems.** These cards add writes:
  - TASK-104 (packages on a VM);
  - TASK-62 (proxy and DNS changes);
  - TASK-63 (new VMs);
  - TASK-57 (an agent opening pull requests);
  - TASK-77 (runnable runbook cells);
  - TASK-105 and 106 (drills that touch data).

  Each is built and tested against fakes. A live run against a real host, a real repository or
  the real Proxmox host needs Evan's go-ahead first.
- **W3-OC-4. Production.** Nothing deploys to production without Evan's go-ahead.
- **W3-OC-5. Merge rule (from wave 2, Evan 2026-12-12).** A PR that is green and clean merges
  without waiting in a queue.
  - Before merging, the lane merges current `main` into the branch and runs `pnpm check`
    locally.
  - If CI is green and GitHub reports the PR as clean, the lane merges and tells the other
    lanes.
  - A lane may ask the others to hold for a PR whose CI is already running, but no green PR
    waits behind one that is red or has conflicts.

## Done means

- The 19 wave-3 tasks are Done on `main`, each through one merged PR with green CI.
- Each new port has a fake adapter, and either Evan's pick of a first real adapter or a
  recorded "fake only for now".
- The execution log has a row per task, and a wave-4 runbook is proposed.

## Execution log

| Lane | Task     | Spec | Status      | Dispatches | PR  | Merged  | Notes                                                                                             |
| ---- | -------- | ---- | ----------- | ---------- | --- | ------- | ------------------------------------------------------------------------------------------------- |
| A    | TASK-104 | 063  | done        | sonnet x2  | 72  | 1634879 | ADR-0042. e2e hang fixed: start-up never gave hygiene the actions port                            |
| A    | TASK-125 | 064  | done        | sonnet x2  | 77  | f8f8791 | Added 2026-12-12 on Evan's word; ADR-0043. Was TASK-113 (id clash with main)                      |
| A    | TASK-41  | 065  | done        | sonnet x3  | 86  | b799efa | ADR-0044. Tailscale read only first; warn only (renewal TASK-133); Inbox 30 days, push 7          |
| A    | TASK-70  | 066  | PR open     | sonnet x3  | 90  |         | ADR-0045. You declare, alerts suggest; filed to Akashic via the knowledge store; assistant drafts |
| A    | TASK-105 |      | not started |            |     |         |                                                                                                   |
| A    | TASK-106 |      | not started |            |     |         |                                                                                                   |
| B    | TASK-52  |      | not started |            |     |         |                                                                                                   |
| B    | TASK-51  |      | not started |            |     |         |                                                                                                   |
| B    | TASK-50  |      | not started |            |     |         |                                                                                                   |
| B    | TASK-49  |      | not started |            |     |         |                                                                                                   |
| B    | TASK-53  |      | not started |            |     |         |                                                                                                   |
| C    | TASK-60  | 073  | merged      | sonnet x2  | #78 | ecae1c6 | Operator: Terraform/OpenTofu, with reconcile; ADR-0061                                            |
| C    | TASK-62  | 074  | merged      | sonnet x2  | #85 | 0a2a880 | Operator: Traefik files + Pi-hole; ADR-0062; follow-up TASK-132                                   |
| C    | TASK-61  | 075  | merged      | sonnet x2  | #88 | 5d23fbc | Operator: Renovate PRs + registry check; ADR-0063                                                 |
| C    | TASK-63  | 076  | merging     | sonnet x2  |     |         | Operator: draft PR, then apply by plan; ADR-0064                                                  |
| D    | TASK-73  |      | not started |            |     |         |                                                                                                   |
| D    | TASK-102 |      | not started |            |     |         |                                                                                                   |
| D    | TASK-55  |      | not started |            |     |         |                                                                                                   |
| D    | TASK-57  |      | not started |            |     |         |                                                                                                   |
| D    | TASK-77  |      | not started |            |     |         |                                                                                                   |
