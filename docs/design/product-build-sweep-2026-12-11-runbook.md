# Product build, wave 1: shell, assistant core, estate data — sweep runbook (2026-12-11)

**You (the session reading this) are the ORCHESTRATOR of one lane** below. The lane is named
in the message that started your thread. Lane A's orchestrator also keeps this file.

- Run each task in your lane through the project's full PDLC: claim, spec, link, worktree,
  delegated implementation, PR, merge.
- Direction is decided, so do not re-litigate it. These sources win, in this order:
  - the decision record `docs/decisions/task-96-product-ia.md`;
  - accepted ADRs in `docs/adr/`, above all ADR-0018 to ADR-0021;
  - `docs/design/product/SPEC.md` (sections 5 to 11 and 15 to 17);
  - `docs/design/design-system/additions-proposal.md`;
  - `docs/design/assistant/capabilities.md`, until TASK-89 turns it into ADRs;
  - the cards themselves.
- The plan of record is the board. This file carries only scope, ordering, doctrine and the log.

**Status:** in progress · operator sign-off on the runbook: 2026-12-11 (operator, decision card: "Sign off, lanes merge on green"; OC-1 and OC-2 answered)

## Read first (in this order)

1. `AGENTS.md`: PDLC rules, model tiers, infra-plane project rules.
2. The decision record, then SPEC.md section 1 (how its rules are tagged) and section 15
   (suggested build order).
3. The sections of SPEC.md your task names, and its open questions in section 17.
4. `backlog task list --plain`, because other lanes move it while you work.
5. The task you are about to execute: `backlog task view TASK-<n> --plain`.

## State when this runbook was written (2026-12-11)

- **Done already:** the chat monorepo sweep (TASK-31 to 36), backup proof (TASK-39, PR #37),
  the assistant capability cards (PR #38), the product design spec (TASK-96, PR #39).
- **Board:** 57 roadmap cards (TASK-37 to 87, most marked placeholder), the assistant cards
  TASK-89 to 95, and the product cards TASK-97 to 102.
- **Spec numbers:** main holds 001 to 030. Each lane takes numbers from its own block, so
  lanes never collide. Check the number against `origin/main` before claiming it.

  | Lane | Block      |
  | ---- | ---------- |
  | A    | 031 to 035 |
  | B    | 036 to 042 |
  | C    | 043 to 046 |

## Scope: wave 1

The board holds far more than one sweep can carry, and most roadmap cards are placeholders
whose scope is settled only when their spec is written. Wave 1 builds the foundations every
later slice sits in: the shell and its parts, the assistant core, and the estate data the
shell and the matrix show. **16 tasks in three lanes.**

Out of wave 1, and why:

- **TASK-102** (pass-through MCP tools) waits on TASK-73, the auth gateway (operator, round 2).
- **The rest of TASK-37 to 87** go to later waves, each with its own runbook. Section "After
  wave 1" proposes the order. Nothing here starts them.

## Lanes

Each lane is one cloud thread with one push branch, and runs its tasks serially. The lanes run
in parallel. **Merges are serial across lanes:** before merging, a lane merges `origin/main`
into its branch, runs `pnpm check` again, and waits for green CI on that merge commit.

### Lane A — the shell (this thread)

Order: **TASK-101, TASK-97, TASK-99, TASK-98, TASK-100.**

- **TASK-101 (sonnet).** Shared Signal additions: the reserved-hue change for `expired` and
  `down`, new icon keys, the shared-icon rule, the Diff view, count as text, gallery and README.
  Footprint: `packages/ui`, `scripts/check-tokens.mjs`, the gallery route. Asks Q5 (built
  Backup flag icons) at spec time.
- **TASK-97 (sonnet).** Header, top bar, user menu, estate tree, entity page frame, bottom tab
  bar, the route map of SPEC section 5.7 with redirects. Footprint: `apps/web` root layout,
  routes, the VM and backup pages, e2e walk. Settles Q7 (route names) in its own spec. Must
  hold: every address that works today still resolves.
- **TASK-99 (sonnet).** The assistant panel, docked with an overlay toggle, on today's cited
  Q&A: same conversation, base context. Runs before TASK-98 (orchestrator's call) so that it
  settles where the conversation component lives before lane B renders display blocks in it,
  and so TASK-94 is unblocked early.
- **TASK-98 (sonnet).** The Inbox with the kinds that exist today (pending plans, backup
  flags), the evidence view, snooze and dismiss as record writes; the landing page from then
  on. Asks Q3 (deadline escalation) and Q4 (rungs and rank) at spec time.
- **TASK-100 (sonnet).** The command bar: go to, run, and hand a question to the assistant.

### Lane B — the assistant core (new thread)

Order: **TASK-89, TASK-90, TASK-91, TASK-92, TASK-93, TASK-95, TASK-94.**

- **TASK-89 (sonnet writes, operator decides).** Four ADRs from the capabilities note and the
  operator's answers already recorded on the card and in the decision record. The lane stops
  when the ADRs are written and puts them to the operator (OC-3). Nothing after it is
  dispatched until each ADR is accepted, amended or rejected. Q1, Q2 and Q11 are settled here.
- **TASK-90 (sonnet).** One capability registry in core, effect classes, the MCP server
  generated from it. Must hold: the 18 hand-registered MCP tools keep their names and output.
- **TASK-91 (sonnet).** The core-owned chat tool loop over read capabilities; tool calling is
  an optional LLM feature, and the built retrieve-then-answer path still works without it.
- **TASK-92 (sonnet).** Display blocks phase 1, filled from tool results by reference.
- **TASK-93 (sonnet).** Plans and record writes in chat: one confirm for own-record writes;
  approval in chat only for non-destructive plans after the raw change is opened. Asks Q10.
- **TASK-95 (sonnet).** Display blocks phase 2 (chart, diff on TASK-101's Diff view,
  structured-graph diagram, stat).
- **TASK-94 (sonnet).** Assist profiles and UI intents. Starts only when TASK-99 (lane A) has
  merged.

### Lane C — estate data (new thread)

Order: **TASK-69, TASK-45, TASK-66, TASK-46.**

- **TASK-69 (sonnet).** The unified change timeline: `/timeline` and the Changes tab. Its
  Changes tab needs the entity frame, so its spec is written at once but its web phase waits
  for TASK-97 to merge; the event store and API phases do not.
- **TASK-45 (sonnet).** Container-runtime port, Docker Engine API adapter and fake, stacks
  and containers in inventory, logs on demand, restart and stop through the write gate.
  Placeholder card: the spec replaces its text with the real scope. How the server reaches each
  engine is OC-4.
- **TASK-66 (sonnet).** The unified health view and healthcheck-of-healthchecks. Placeholder
  card: its sources are settled in its spec, from what TASK-45 and the built ports return.
- **TASK-46 (sonnet).** Entity pages and the coverage matrix. Waits for TASK-97 and TASK-66.
  Asks Q6 (where per-service metadata lives) at spec time.

## Shared files across lanes

- **`apps/web` root layout and header:** lane A owns them. Lanes B and C add no header control
  and no top-level route outside SPEC section 5.7.
- **`packages/contracts` error registry:** append-only. A new code goes at the end of its
  group; on a merge conflict, keep both.
- **MCP tools:** if TASK-90 has merged, a new tool is a registry entry. If not, it is added the
  built way, and TASK-90 moves it when it merges second.
- **`backlog/`:** a lane edits only its own cards, on its own branch. New cards and triage go
  to the lane A orchestrator, who batches them into one `board: sync` commit.

## Tiers and dispatch

Tiers come from `.claude/model-tiers.json`. Every task runs at `defaultTier` (sonnet).
Escalating to opus is an operator checkpoint recorded on the card before dispatch.

- Dispatch the `sonnet-implementer` agent and pass `model: sonnet` too. One fresh implementer
  per `tasks.md` phase; grouping small adjacent phases is a recorded call.
- Record `Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=<id>` on the card per dispatch.
  On this host the subagent transcript is not readable, so `served=` comes from the
  implementer's report and the notes say so.
- Every dispatch prompt says: work only in the named worktree; commit per task as
  `TASK-<n> T0xx: …`; never push, rebase or run backlog commands; tests first where behaviour
  changes. Implementers do not run e2e; CI does.
- UI tasks: the implementer screenshots each new screen at the widths the card names, in both
  themes, and the orchestrator compares them with `docs/design/product/confirmed/` before the PR.

**Spec authoring:** the lane orchestrator writes each spec set with `speckit-specify`,
`speckit-plan` and `speckit-tasks`, inside the task worktree, on top of the claim commit. The
container notes from the last sweep hold: `npm i -g backlog.md`; `pnpm install` plain;
`npm_config_manage_package_manager_versions=false TURBO_TELEMETRY_DISABLED=1` for turbo runs;
no Docker, so store-postgres tests fail locally and only CI proves them.

## Per-PR gates

- `pnpm check` before every PR, and again after merging `origin/main` in.
- `pnpm exec biome format --write docs/` after any docs edit, then `bash scripts/check-denylist.sh`
  before every push.
- CI: `check`, `e2e`, `secrets (gitleaks)` and the deny-list scan all green.
- The card carries its plan, dispatch lines, AC ticks and final summary, and is Done, on the
  task's branch before merge.
- `docs/wiki/` does not exist, so there is nothing to re-pin.

## Operator checkpoints (do not proceed silently)

- **OC-1. Branches.** Each thread may push only to its own `claude/project-thread-*` branch.
  Each task uses that branch name, restarted from `origin/main` after the previous PR merges,
  in `.worktrees/task-<n>`. This departs from the `task-<n>-<slug>` naming in `AGENTS.md`.
  Signing off accepts it.
- **OC-2. Merge authority.** Either each lane merges its own PR when all four checks are green,
  or the operator merges each PR. Asked at sign-off. Pushing and opening each PR is covered by
  the sign-off either way.
- **OC-3. TASK-89's ADRs.** The operator accepts, amends or rejects each ADR. Lane B does not
  start TASK-90 before that.
- **OC-4. TASK-45 engine access.** TLS socket, SSH tunnel or relay is the operator's pick, by
  decision card at spec time. No site value goes in the repo. Running container actions
  against a real host, even in a live test, needs the operator's go-ahead first.
- **OC-5. Spec open questions.** Q3, Q4 (TASK-98), Q5 (TASK-101), Q6 (TASK-46) and Q10
  (TASK-93) are asked once by decision card when the spec is written. The lane works on the
  "until then" answer of SPEC section 17 meanwhile, and does not merge until it is answered.
- **OC-6. Production.** Nothing in this sweep deploys to production or writes to the real
  Proxmox host. A deploy needs the operator's go-ahead.
- **OC-7.** Tier escalation, and any gate that cannot go green without changing behaviour,
  stop the task. The orchestrator reports; it does not skip, disable or loosen a gate.

## After wave 1 (proposed, not in scope)

A later runbook takes the next wave. Proposed order, from the board's dependencies:

1. TASK-38 scheduler and TASK-54 agent runtime, the two foundations most cards wait on.
2. Built on wave 1: TASK-43, 47, 48, 59, 64, 67, 68; then TASK-40, 41, 42, 44.
3. Agents: TASK-56, 53, 57, 58, 61, 63, 77.
4. Platform: TASK-71, 72, 73 (then TASK-102), 74, 86.
5. Knowledge: TASK-49, 50, 51, 52, 37.
6. Parked cards (TASK-78, 81, 82, 83, 85, 87) stay parked until the operator lifts them.

## Done means

- The 16 wave-1 tasks are Done on `main`, each through one merged PR with green CI.
- TASK-89's ADRs carry the operator's verdicts.
- The execution log has a row per task, and a wave-2 runbook is proposed to the operator.

## Execution log

| Lane | Task     | Spec | Branch state | Dispatch                                                                            | PR  | Merged     | Notes                                                                                                              |
| ---- | -------- | ---- | ------------ | ----------------------------------------------------------------------------------- | --- | ---------- | ------------------------------------------------------------------------------------------------------------------ |
| A    | TASK-101 | 031  | merged       | sonnet (phases 1-3, grouped)                                                        | #41 | 2026-12-11 | Q5: all four icon changes. CI green; deny-list caught the prod host name in the runbook                            |
| A    | TASK-97  | 032  | merged       | sonnet x2 (phase 1; phases 2-3)                                                     | #44 | 2026-12-11 | D1: links join as pages land (AC #1 reworded). CI green                                                            |
| A    | TASK-99  | 033  | merged       | sonnet x3 (phase 1; phases 2-3; CI e2e fix), haiku (placeholder)                    | #47 | 2026-12-11 | interim until TASK-94: no tools, static suggestions. CI caught a 1 px header overlap at 820 px                     |
| A    | TASK-98  | 034  | merged       | sonnet x4 (phase 1; phases 2-3 + fix-ups; two main merges), haiku x2 (CI e2e fixes) | #48 | 2026-12-11 | Q3 no escalation, Q4 keep pills. Inbox writes operator-only for agents; they declare preview and inverse (TASK-93) |
| A    | TASK-100 | 035  | PR open      | sonnet x1 (T001-T007)                                                               |     |            | Run never writes: it opens the entity page with ?run= and focuses the built button                                 |
| B    | TASK-89  | 036  | not started  |                                                                                     |     |            |                                                                                                                    |
| B    | TASK-90  | 037  | not started  |                                                                                     |     |            |                                                                                                                    |
| B    | TASK-91  | 038  | not started  |                                                                                     |     |            |                                                                                                                    |
| B    | TASK-92  | 039  | not started  |                                                                                     |     |            |                                                                                                                    |
| B    | TASK-93  | 040  | not started  |                                                                                     |     |            |                                                                                                                    |
| B    | TASK-95  | 041  | not started  |                                                                                     |     |            |                                                                                                                    |
| B    | TASK-94  | 042  | not started  |                                                                                     |     |            |                                                                                                                    |
| C    | TASK-69  | 043  | merged       | sonnet x6, haiku x2 (served as pinned, per implementer reports)                     | #42 | 2026-12-11 | Changes tab on VM and node; list_timeline is a registry op                                                         |
| C    | TASK-45  | 044  | not started  |                                                                                     |     |            |                                                                                                                    |
| C    | TASK-66  | 045  | not started  |                                                                                     |     |            |                                                                                                                    |
| C    | TASK-46  | 046  | not started  |                                                                                     |     |            |                                                                                                                    |
