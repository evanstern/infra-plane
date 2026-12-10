# Production deploy, infra-plane side: TASK-14, TASK-15 — sweep runbook (2026-12-09)

**You (the session reading this) are the ORCHESTRATOR** for the tasks below. Run each
through the host project's full PDLC: spec, link, worktree, delegated implementation, PR,
merge, re-ground. Parallelize within lanes, merge serially, and treat merge conflicts as
routine. Direction is decided. The board cards and the operator decisions of 2026-12-09
(Akashic entry "infra-plane production on the homelab host: Authelia, pull-timer CD, Proxmox after
live suite") win; do not re-litigate them. The plan of record is the board; this file
carries only ordering, doctrine and the log.

**Status:** signed-off · operator sign-off on lanes: 2026-12-09 (operator, in session; OC-1 answered)

## Read first (in this order)

1. `AGENTS.md` (PDLC rules, model tiers, infra-plane project rules).
2. `docs/deploy.md`, `deploy/compose.yaml`, `deploy/.env.example`, `.github/workflows/release.yml`.
3. `docs/adr/0014-container-deployment.md` and `docs/adr/README.md` (ADR format and supersede rule).
4. `specs/001-vm-lifecycle/` (Proxmox adapter, opt-in live suite) for TASK-15.
5. `backlog task list --plain`, because other sessions move it while you work.
6. The task you are about to execute: `backlog task view TASK-<n> --plain`.

## State when this runbook was written (2026-12-09, main at 21b8b47)

- **Done already:** TASK-1 to TASK-13.
- **In flight in other sessions:** none on this board. Other harness worktrees exist
  (`cool-mclaren`, `gifted-chatelet`, `gracious-wright`); none holds a claimed card.
- **Paused (untouched):** none.
- **Queued (this runbook's scope):** TASK-14, TASK-15.
- **Downstream, out of scope here (homelab repo, its own board and runbook):** TASK-136
  (Authelia), TASK-138 (infra-plane stack on the homelab host), TASK-137 (ADR-027 pull timer),
  TASK-139 (parked). They start after TASK-14 merges; TASK-138's Proxmox step waits for TASK-15.

## Execution lanes (dependency-ordered; parallelize within a lane)

The two tasks share no file footprint. TASK-14 runs end to end now. TASK-15's spec is
written now; its run waits for operator checkpoint OC-3.

**Lane 1. Start immediately:**

- **TASK-14 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).** Spec 008.
  - Publish a multi-arch image on each push to main, tagged `main` and `sha-<short>`; keep tag releases.
  - Complete `deploy/compose.yaml`: pass every slice-2 variable and take `IP_HYPERVISOR` from the environment.
  - Write ADR-0016 for the main-branch image channel.
  - Footprint: `.github/workflows/release.yml`, `deploy/compose.yaml`, `deploy/.env.example`, `docs/deploy.md`, `docs/adr/0016-*.md`, `README.md` ADR list.
  - Justification: the card and the operator decisions settle every call. The ADR records a decision already made.
  - Merges first.
- **TASK-15 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).** Spec 009.
  - Spec now. The run waits for OC-3.
  - Implementation is dispatched only for fixes the live run exposes, in `packages/hypervisor-proxmox/`.
  - The orchestrator runs the live suite itself, because running a test is verification, not implementation.
  - Justification: fixes target a written contract suite.
  - Merges second.

Tiers and model IDs come from `.claude/model-tiers.json`. `tiers.mjs --root . --check` exited 0
on 2026-12-09. Every task runs at `defaultTier` (sonnet). Escalating to opus is an operator
checkpoint recorded before dispatch. Dispatch by naming the `sonnet-implementer` agent, and
verify the served model from the first dispatch's transcript before any sibling dispatch.
Record one `Dispatch: tier=… pinned=… served=…` line on the card per dispatch.

**Dispatch rules:**

- **One fresh implementer per `tasks.md` phase.** Group small adjacent phases only as a recorded call. The phase handoff is the spec dir, the tasks.md ticks and the branch's commits.
- **Update the task's execution-log row at each dispatch boundary.**
- **Every dispatch prompt carries a turn-hygiene block:**
  - Batch independent reads and checks as parallel tool calls.
  - Keep narration between calls minimal.
  - Start every Bash command with `cd <absolute worktree path> &&`.
  - Commit per task as `TASK-<n> T0xx: …` with the implementer's Co-Authored-By line.
  - Never push, never rebase, never run backlog commands.
  - Implementer-stuck rule: consult the advisor once after two failed attempts at the same gate or test, and report the `Advisor:` line.
- **Implementers do not run e2e or the live suite.** Only the orchestrator runs them.

**Spec authoring:** the orchestrator writes each spec set with `speckit-specify`,
`speckit-plan` and `speckit-tasks`, inside the task worktree, on top of the claim commit.
Pass `--number NNN` to `create-new-feature.sh`.

## Per-PR gates this project enforces

- **Merge-drift gate: absent.** Raw git stands. Before every PR, run `git fetch origin` and confirm the branch contains `origin/main`.
- **`pnpm check`** before every PR.
- **`bash scripts/check-denylist.sh`** before every push.
- **CI `secrets (gitleaks)`.** Answer a false positive with a `.gitleaksignore` line and a reason. Never rewrite history.
- **No site data.** Workflow files, compose files and docs use placeholders only (`example.internal`, `<owner>`).
- **Workflow actions stay SHA-pinned** with a version comment, as in `release.yml` today.
- **E2E** for any PR touching `apps/web` or `apps/server`: `docker compose -f deploy/compose.demo.yaml up -d --build --wait`, then `pnpm exec playwright test`, then `down -v`.
- **Compose validity (TASK-14):** `docker compose -f deploy/compose.yaml --env-file deploy/.env.example config` must succeed with stub secret files.
- **ADR rule.** A decision that changes an accepted ADR supersedes it with a new ADR. TASK-14's ADR-0016 must state whether it supersedes or extends ADR-0014.
- **Re-ground.** There is no `docs/wiki/`, so no wiki re-pin is needed.

## Per-task artifacts required before PR

- [ ] `specs/NNN-<slug>/` carries a real `spec.md`, `plan.md` (constitution-checked against `.specify/memory/constitution.md`) and `tasks.md`, committed on the task's branch. Planned numbers: TASK-14 → 008, TASK-15 → 009. Check each number against `origin/main` before claiming it.
- [ ] The card carries its Spec marker from the claim commit. Phase ACs are seeded from tasks.md before implementation dispatch.
- [ ] One `Dispatch: tier=<tier> pinned=<model-id> served=<model-id>` line per dispatch, with `served=` read from the transcript.
- [ ] One `Advisor: phase=<checkpoint-id> served=<model-id> outcome=<adopted|diverged>` line per consult.
- [ ] Done is set only by `spec-bridge:sync`'s derived plan, run on the task branch before merge.
- [ ] TASK-15 only: the live-suite result, the commit tested and the TLS choice are in the card's notes. No host name, IP, token id or VM id enters a tracked file.
- **Escape lines (operator-signed only):** none.

## Concurrency & conflict doctrine

- **Hotspots:** `docs/deploy.md` (TASK-14 edits it; TASK-15 may add a live-run note). `backlog/tasks/` (each task edits only its own card file).
- **No rebases, ever.** The root-guard hook forbids them. Reconcile by merging `origin/main` into the branch. PRs land with a merge commit: `gh pr merge --merge --match-head-commit <sha>`.
- **Worktrees:** cut from `origin/main`, then nest under the session worktree, because the harness refuses writes under the root's `.worktrees/`:
  - `git worktree add .worktrees/task-<N> -b task-<N>-<slug> origin/main`, run from the session worktree.
  - Record this deviation on each card.
  - Run board and spec commands inside the task worktree; board edits ride the task branch.
- **Claim before work:** the first commit claims the task (card → In Progress, stub `specs/NNN-<slug>/`, `spec-bridge:link` marker). Push it at once with `git push -u origin <branch>`.
- **A rejected push means you lost the race.** Fetch and re-read the board and `specs/`. If the task or number is taken, stop the lane and tell the operator.
- **After every history move, re-run all gates.**
- **Before deleting a branch or worktree,** verify the PR merged: `gh api repos/<owner>/<repo>/pulls/<n> --jq .merged`.
- **Board edits not tied to one task** land as a `board: sync` commit fast-forwarded onto `main`.

## Operator checkpoints (do not proceed silently)

- **OC-1 (sign-off): merge authority.** The orchestrator merges each sweep PR with a merge commit once CI is green and the per-task artifacts check true. It does not ask again per PR. This holds only if the operator signs this line. **Signed by the operator 2026-12-09.**
- **OC-2 (after TASK-14's first main push): GHCR visibility.** The first image publishes as a new package, probably private. The operator sets it public in GitHub's package settings. The orchestrator then proves an anonymous `docker pull` of `:main` before ticking the AC.
- **OC-3 (before TASK-15's run): Proxmox access.** The operator:
  - creates the InfraPlane role and a privilege-separated token per `docs/deploy.md`;
  - stores the secret in Vaultwarden;
  - names one throwaway VM for destructive steps;
  - chooses the TLS setting (private CA file or insecure TLS).
    Agents never create tokens or read the secret into chat.
- **OC-4 (before TASK-15's run): approval to run against the real host.** The orchestrator states which suite steps are destructive and which VM they target. It runs only on the operator's yes.
- **Tier escalations and lane amendments.** Amend this file, record why, and tell the operator.

## Done means

- TASK-14 and TASK-15 are Done on the board, each via its own merged PR.
- `specs/008` and `specs/009` each hold spec.md, plan.md and tasks.md, and each card keeps its Spec marker.
- A `:main` image for the merge commit is on GHCR and pulls anonymously.
- CI is green on `main`: check, e2e, gitleaks, deny-list, release.
- `git worktree list` shows no sweep worktrees.
- This file's execution log is complete and its status is `done`.

## Execution log

| date       | task    | PR  | merge   | tokens/cost (best-effort)                  | notes                                                                                                                                                                            |
| ---------- | ------- | --- | ------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-09 | (sweep) | —   | —       | —                                          | Runbook drafted.                                                                                                                                                                 |
| 2026-12-09 | (sweep) | —   | —       | —                                          | Operator signed off lanes as drafted; OC-1 merge authority granted.                                                                                                              |
| 2026-12-09 | TASK-14 | #13 | 1322f56 | 2 sonnet dispatches, ~185k subagent tokens | `:main` channel and complete Compose file (ADR-0016). ACs #2/#3 proven post-merge by release run 48476355919, after TASK-28.                                                     |
| 2026-12-10 | TASK-28 | #22 | —       | separate session                           | Native amd64/arm64 release builds and doc-only paths-ignore (ADR-0017). The first emulated `:main` build ran over an hour and was cancelled; native builds take about 2 minutes. |
| 2026-12-10 | TASK-29 | #27 | fbfabca | separate session                           | Found on the first production visit: a signed-out `/` rendered the 401 error page. Live in production via the homelab pull timer on 2026-12-10.                                  |
| 2026-12-10 | TASK-15 | —   | —       | —                                          | Waits on the operator's Proxmox token, throwaway VM and TLS choice (OC-3), then approval to run (OC-4). The homelab-side switch is tracked separately.                           |
