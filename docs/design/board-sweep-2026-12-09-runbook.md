# Board sweep: TASK-8, TASK-10, TASK-11 — sweep runbook (2026-12-09)

**You (the session reading this) are the ORCHESTRATOR** for the tasks below. Run each
through the host project's full PDLC: spec, link, worktree, delegated implementation, PR,
merge, re-ground. Parallelize within lanes, merge serially, and treat merge conflicts as
routine. Direction is decided. The board cards and the merged specs 001 and 002 win; do not
re-litigate them. The plan of record is the board; this file carries only ordering, doctrine
and the log.

**Status:** done · 2026-12-09 · operator sign-off on lanes: 2026-12-09 (operator, in session; OC-1, OC-2 and OC-3 answered)

## Read first (in this order)

1. `AGENTS.md` (PDLC rules, model tiers, infra-plane project rules).
2. `specs/002-design-system/` and `docs/decisions/task-9-design-direction.md` for TASK-10 and TASK-11.
3. `specs/001-vm-lifecycle/` and `docs/adr/` (ADR-0005 ports and adapters, ADR-0011 record ownership) for TASK-11.
4. `backlog task list --plain`, because other sessions move it while you work.
5. The task you are about to execute: `backlog task view TASK-<n> --plain`.

## State when this runbook was written (2026-12-09, main at af55cff)

- **Done already:** TASK-1 to TASK-7, TASK-9 (PR #7 merged).
- **In flight in other sessions:** none in this repo.
- **Paused (untouched):** none.
- **Queued (this runbook's scope):** TASK-8, TASK-10, TASK-11.

## Execution lanes (dependency-ordered; parallelize within a lane)

The three tasks share no hard dependency. Their file footprints are almost disjoint, so they
develop in parallel and merge serially, smallest first.

**Lane 1. Start immediately, in parallel:**

- **TASK-8 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Fix `scripts/check-denylist.sh` to use one regex dialect on macOS and Linux, and fail on grep errors.
  - Footprint: `scripts/check-denylist.sh`, `scripts/test-check-denylist.sh`.
  - Justification: the card settles the fix.
  - Probed 2026-12-09 on Apple Git 2.54:
    - `git grep -E '\b…\b'` misses silently (exit 1).
    - `git grep -P` matches.
    - An invalid `-P` pattern exits 128.
  - So the card's `-P` fix works on macOS.
  - Merges first.
- **TASK-10 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Add state-table families for node status, VM lock and agent-key status.
  - Replace the last three stock badges.
  - Footprint:
    - `apps/web/app/lib/states.ts`, `apps/web/app/styles/contrast-pairs.json` and `apps/web/app/routes/{inventory,vms.$vmid,agent-keys,design}.tsx`, plus `apps/web/test/`.
    - Everything that asserts the "28 entries" count: `docs/design/design-system/token-check-report.md`, `docs/design/design-system/README.md`, the gallery's own text, `e2e/gallery.spec.ts`, and spec 002's prose (by amendment note, not rewrite).
  - Justification: the spec fixes each new state's family, icon, label and rung against the existing ladder. The implementer then works to a written pattern.
  - Merges second.
- **TASK-11 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Add timestamps to live task-log lines.
  - Footprint: `packages/core/src/ports/hypervisor.ts` (`TaskLogLine`), `packages/core/src/app/gate.ts`, `packages/hypervisor-{fake,proxmox}`, possibly `packages/store-{postgres,memory}` and a migration, `apps/server/src/api/plans.ts`, `apps/web/app/routes/plans.$id.tsx`.
  - Justification: spec work is blocked on operator checkpoint OC-1. Once OC-1 is answered, the spec settles the remaining calls.
  - Merges third.
  - If OC-1 is answered "accept the gap", TASK-11 becomes a spec amendment only (FR-016) and drops to haiku.

Tiers and model IDs come from `.claude/model-tiers.json`. `tiers.mjs --root . --check` exited 0
on 2026-12-09. Every task runs at `defaultTier` (sonnet). Escalating to opus is an operator
checkpoint recorded before dispatch. Dispatch by naming the `sonnet-implementer` agent, and
verify the served model from the first dispatch's transcript before any sibling dispatch.
Record one `Dispatch: tier=… pinned=… served=…` line on the card per dispatch.

**Dispatch rules:**

- **One fresh implementer per `tasks.md` phase.** Group small adjacent phases only as a recorded call. The phase handoff is the spec dir, the tasks.md ticks and the branch's commits. Nothing passes between phases through chat. TASK-9's single long-lived agent grew past 340k tokens; this rule prevents that.
- **Update the task's execution-log row at each dispatch boundary,** for example `phases: 1-2 done, 3 dispatched`.
- **Every dispatch prompt carries a turn-hygiene block:**
  - Batch independent reads and checks as parallel tool calls.
  - Keep narration between calls minimal.
  - Start every Bash command with `cd <absolute worktree path> &&`.
  - Commit per task as `TASK-<n> T0xx: …` with the implementer's Co-Authored-By line.
  - Never push, never rebase, never run backlog commands.
  - Implementer-stuck rule: the implementer may consult the advisor once after two failed attempts at the same gate or test. It reports the `Advisor:` line in its final report.
- **Implementers do not run e2e.** Only the orchestrator runs the demo stack, and one branch at a time. All branches share one compose project and port 8080, so parallel `up` and `down -v` runs destroy each other.

**Spec authoring:**

- The orchestrator writes each spec set with the `speckit-specify`, `speckit-plan` and `speckit-tasks` skills, inside the task worktree, on top of the claim commit.
- `.specify/scripts/bash/create-new-feature.sh` makes no git calls (verified 2026-12-09), so it does not switch branches. Pass `--number NNN` so it uses the claimed number.

## Per-PR gates this project enforces

- **Merge-drift gate: absent** (`scripts/check-merge-drift.mjs` does not exist). Raw git stands. Before every PR, run `git fetch origin` and confirm the branch contains `origin/main`.
- **`pnpm check`.** It runs lint, boundaries, tokens, typecheck, the web build and vitest. Run it before every PR.
- **`bash scripts/check-denylist.sh`.** Run it before every push.
  - Until TASK-8 merges, the local run is unreliable for `\b` patterns on macOS.
  - CI's Linux run is authoritative.
- **CI `secrets (gitleaks)`.** It scans HEAD's history.
  - A false positive in history is answered by a `.gitleaksignore` fingerprint line with a reason comment.
  - Never rewrite history to answer one.
- **E2E.**
  - For any PR touching `apps/web` or `apps/server`, run `pnpm exec playwright test` against a freshly built demo stack: `docker compose -f deploy/compose.demo.yaml up -d --build --wait`.
  - Run it once with the default colour scheme and once with `colorScheme: "dark"`, using a temporary config that extends `playwright.config.ts`.
  - Run `down -v` between the two runs and after the second.
- **`scripts/check-tokens.mjs`.** It runs inside `pnpm check`. For TASK-10, a new state that uses amber must be added to the warn allowlist in `contrast-pairs.json`.
- **ADR rule.** A decision that changes an accepted ADR supersedes it with a new ADR (`docs/adr/README.md`). TASK-11 must check whether a port change or a stored record touches ADR-0005 or ADR-0011.
- **Re-ground.** There is no `docs/wiki/`, so no wiki re-pin is needed.

## Per-task artifacts required before PR

- [ ] `specs/NNN-<slug>/` carries a real `spec.md`, `plan.md` (constitution-checked against `.specify/memory/constitution.md`) and `tasks.md`, all committed on the task's branch. Planned numbers: TASK-8 → 003, TASK-10 → 004, TASK-11 → 005. Check each number against `origin/main` before claiming it.
- [ ] The card carries its Spec marker from the claim commit (`spec-bridge:link` against the stub). Phase ACs are seeded from tasks.md before implementation dispatch.
- [ ] One `Dispatch: tier=<tier> pinned=<model-id> served=<model-id>` line per dispatch, with `served=` read from the transcript.
- [ ] One `Advisor: phase=<checkpoint-id> served=<model-id> outcome=<adopted|diverged>` line per consult.
- [ ] Done is set only by `spec-bridge:sync`'s derived plan, run on the task branch before merge.
- **Escape lines (operator-signed only):** none.

## Concurrency & conflict doctrine

- **Hotspots:**
  - `apps/web/app/routes/design.tsx` (gallery). TASK-10 adds sections. TASK-11 may add a timestamped log sample.
  - `apps/web/app/lib/fixtures.ts`.
  - `backlog/tasks/` (each task edits only its own card file).
- **No rebases, ever.** The root-guard hook forbids them repo-wide.
  - Reconcile a branch by merging `origin/main` into it.
  - PRs land with a merge commit: `gh pr merge --merge --match-head-commit <sha>`.
  - Never squash, never force-push.
- **Worktrees:**
  - Cut each at `.worktrees/task-<N>` from `origin/main`: `git worktree add .worktrees/task-<N> -b task-<N>-<slug> origin/main`.
  - The root checkout is read-only and stays on `main`, fast-forwarded.
  - Run board and spec commands inside the task worktree, because board edits ride the task branch (AGENTS.md).
- **Claim before work:**
  - The first commit on the branch claims the task: card → In Progress, the stub `specs/NNN-<slug>/`, and the `spec-bridge:link` marker.
  - Push immediately with `git push -u origin <branch>`.
- **A rejected push means you lost the race.**
  - Fetch, then re-read the board and `specs/`.
  - If the task or number is now taken, stop the lane and tell the operator.
  - Otherwise, merge `origin/main` into the branch and push again.
- **After every history move, re-run all gates:** `pnpm check`, the denylist check and, for app changes, e2e.
- **Before merging the next PR,** merge the new `origin/main` into it and re-run its gates.
- **Before deleting a branch or worktree,** verify the PR merged: `gh api repos/<owner>/<repo>/pulls/<n> --jq .merged`.
- **Board cards not tied to one task** (new follow-ups, the runbook log) land as a `board: sync` commit fast-forwarded onto `main`.

## Operator checkpoints (do not proceed silently)

- **OC-1 (before TASK-11's spec): which timestamp does a live log line show?** **Decided 2026-12-09 by the operator: (a) capture during apply.** Verified 2026-12-09:
  - `TaskLogLine` is `{n, text}`.
  - The Proxmox adapter maps `/tasks/{upid}/log` rows `{n, t}` and has no per-line time.
  - The log is read only on demand, by the SSE handler in `apps/server/src/api/plans.ts` and the MCP tool `get_task_log`.
  - The apply loop in `packages/core/src/app/gate.ts` already polls `taskStatus` while a task runs.
  - Choose one of:
    - (a) **Capture during apply.** The apply loop also pulls new log lines on each status poll and stores them with the server's receive time. Replays and late viewers read the stored lines with their original times. This needs a record-store change and a migration, and checks against ADR-0011. It is the largest option.
    - (b) **Stamp on first read and store.** This is cheaper, but the time recorded is when someone first viewed the line, not when it was produced. If nobody watched the apply, every line carries the first viewer's time.
    - (c) **Accept the gap.** Amend FR-016 in spec 002 to "timestamps when the source provides them". TASK-11 becomes a spec amendment and drops to haiku.
- **OC-2 (at TASK-10's spec): review the new families.** **Decided 2026-12-09 by the operator: approved as proposed in specs/004.**
  - The spec proposes a family, icon, label and rung for node online, offline and unknown, and for agent-key active and revoked.
  - VM lock is an open-valued tag, not a fixed set (Proxmox lock values include backup, snapshot, migrate and others). The spec states how one "locked" state carries the raw lock name as its label, so the table stays closed.
  - The operator approves the proposal before dispatch, because the colour vocabulary is a design decision.
- **OC-3 (sign-off): merge authority.** The orchestrator merges each sweep PR with a merge commit once CI is green and the per-task artifacts check true. It does not ask again per PR. This holds only if the operator signs this line. **Signed by the operator 2026-12-09.**
- **Tier escalations and lane amendments.** Amend this file, record why, and tell the operator.

## Done means

- TASK-8, TASK-10 and TASK-11 are Done on the board, each via its own merged PR.
- `specs/003`, `specs/004` and `specs/005` each hold spec.md, plan.md and tasks.md, and each card keeps its Spec marker.
- CI is green on `main`: check, e2e, gitleaks, deny-list.
- `git worktree list` shows no sweep worktrees.
- This file's execution log is complete and its status is `done`.

## Execution log

| date       | task    | PR  | merge   | tokens/cost (best-effort)               | notes                                                                                                                                                                                                                                                                                                                                     |
| ---------- | ------- | --- | ------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-09 | (sweep) | —   | —       | —                                       | Runbook drafted. Advisor: phase=unscheduled-sweep-lanes served=claude-fable-5-2 outcome=adopted                                                                                                                                                                                                                                           |
| 2026-12-09 | (sweep) | —   | —       | —                                       | Operator signed off lanes; OC-1 = (a) capture during apply; OC-3 merge authority granted; execution moves to a fresh session.                                                                                                                                                                                                             |
| 2026-12-09 | (sweep) | —   | —       | —                                       | Adopted by a fresh orchestrator session. Authority verified (signed-off, committed at 2da8acd, cards exist); board snapshot matches; tiers.mjs --check exit 0. Deviation: the harness refused writes under the root's `.worktrees/`, so task worktrees live at `.claude/worktrees/<session>/.worktrees/task-<N>` (recorded on each card). |
| 2026-12-09 | (sweep) | —   | —       | —                                       | Advisor: phase=unscheduled-spec-review served=claude-fable-5-2 outcome=adopted (specs 003–005 amended before planning).                                                                                                                                                                                                                   |
| 2026-12-09 | (sweep) | —   | —       | —                                       | OC-2 answered by the operator: TASK-10 families approved as proposed in specs/004 (Node offline pale red, offline joins the reserved danger list).                                                                                                                                                                                        |
| 2026-12-09 | TASK-8  | #8  | 8452531 | 1 dispatch, ~74k subagent tokens        | phases 1-2 grouped into one sonnet dispatch (served claude-sonnet-5-5); self-test 12/12; local scan clean; CI green; Done via spec-bridge sync.                                                                                                                                                                                           |
| 2026-12-09 | TASK-10 | —   | —       | 3 dispatches, ~228k subagent tokens     | phases 1, 2-4, 5 done (served claude-sonnet-5-5); origin/main merged in; e2e running.                                                                                                                                                                                                                                                     |
| 2026-12-09 | TASK-11 | —   | —       | 1 dispatch so far, ~88k subagent tokens | phase 1 done (served claude-sonnet-5-5); phase 2 dispatched; T023 added (server routing lists lacked task-log).                                                                                                                                                                                                                           |
| 2026-12-09 | TASK-10 | #9  | 8c52c4b | 4 dispatches, ~295k subagent tokens     | phases 1, 2-4, 5 plus T019 (e2e finding: a stale "Revoked" assertion), all served by claude-sonnet-5-5; e2e 10/10 in light and dark; CI green; Done via spec-bridge sync.                                                                                                                                                                 |
| 2026-12-09 | TASK-11 | #10 | 5039df3 | 4 dispatches, ~362k subagent tokens     | phases 1, 2, 3, 4-5, all served by claude-sonnet-5-5; T023 added (server routing lists lacked task-log); spec 002 note conflict resolved by keeping both notes; e2e 10/10 in light and dark after merging TASK-10; CI green; Done via spec-bridge sync.                                                                                   |
| 2026-12-09 | (sweep) | —   | —       | —                                       | Output gate: TASK-8, 10 and 11 Done via merged PRs #8, #9, #10. Spec markers present. specs/003-005 each hold spec, plan and tasks. CI green on main at 5039df3. No sweep worktrees remain. Status → done.                                                                                                                                |
