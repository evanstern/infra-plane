# Cited Q&A debt: TASK-16 to TASK-27 — sweep runbook (2026-12-10)

**You (the session reading this) are the ORCHESTRATOR** for the tasks below.

- Run each task through the project's full PDLC: spec, link, worktree, delegated implementation, PR, merge.
- Parallelize within lanes, merge serially, and treat merge conflicts as routine.
- Direction is decided, so do not re-litigate it. These sources win:
  - the triage record `docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`;
  - the cards it produced;
  - the merged spec `specs/007-cited-qa/`.
- The plan of record is the board. This file carries only ordering, doctrine and the log.

**Status:** done · operator sign-off on lanes: 2026-12-10 (operator, in session; OC-1 and OC-5 answered) · closed 2026-12-10

## Read first (in this order)

1. `AGENTS.md`: PDLC rules, model tiers, infra-plane project rules.
2. The triage record above, plus its evaluation report `docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md`. Every card cites its finding (F-number) and file:line evidence there.
3. `specs/007-cited-qa/`: spec, plan, research, data-model and contracts. ADR-0010, 0011 and 0015.
4. `backlog task list --plain`, because other sessions move it while you work.
5. The task you are about to execute: `backlog task view TASK-<n> --plain`.

## State when this runbook was written (2026-12-10, main at b4d5103)

- **Done already:**
  - TASK-1 to TASK-13. TASK-13 (cited Q&A) merged as PR #12 at b26bd55.
  - The refactor triage of TASK-13 landed at e7a7e14.
- **In flight in other sessions** (do not duplicate; expect their merges):
  - **TASK-14:** the production image channel and Compose file, spec 008, branch `task-14-main-image-channel`.
  - **TASK-15:** the Proxmox live suite, spec 009.
  - Both are run by `docs/design/prod-deploy-sweep-2026-12-09-runbook.md`, which is signed off.
- **Paused — untouched:** none.
- **Queued (this runbook's scope):** TASK-18, 16, 17, 19 · TASK-20, 21, 22, 27 · TASK-23, 25 · TASK-24, 26.
- **Spec numbers:** 008 and 009 are held by the other sweep. Planned numbers:

  | Task    | Spec | Task    | Spec | Task    | Spec |
  | ------- | ---- | ------- | ---- | ------- | ---- |
  | TASK-18 | 010  | TASK-20 | 014  | TASK-23 | 018  |
  | TASK-16 | 011  | TASK-21 | 015  | TASK-25 | 019  |
  | TASK-17 | 012  | TASK-22 | 016  | TASK-24 | 021  |
  | TASK-19 | 013  | TASK-27 | 017  | TASK-26 | 022  |

  Check each number against `origin/main` before claiming it, and renumber on a collision.

## Execution lanes (dependency-ordered; parallelize within a lane)

**Footprint hotspots drive the lanes.** `packages/core/src/app/qa.ts` is touched by TASK-17, 21, 23, 24 and 27. `qa-judge.ts` is touched by 16 and 23, and `qa-recover.ts` by 17 and 23. `packages/llm-openai/src/adapter.ts` is touched by 16, 21 and 26. The web files `qa-conversation.tsx` and `qa-session.ts` are touched by 17, 22 and 25. The server files `index.ts` and `app.ts` are touched by 20 and 26. `apps/server/src/config.ts`, `docs/deploy.md` and the `deploy/` env and compose examples are touched by 16 and 26, and by TASK-14 (other sweep).

**Lane 1. Start immediately, in parallel. Merge in this order:** TASK-18, TASK-19, TASK-16, TASK-17.

TASK-17's spec is written in parallel, but its implementation dispatch waits until TASK-16 merges.

- **TASK-18 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: type-check test files in `pnpm check`. F4.
  - Footprint: `tsconfig*.json` (root and per package), `package.json` `check`/`typecheck` scripts, `apps/web` typecheck, and type fixes across test files of every package.
  - Size, measured 2026-12-10 with the workspace built: 26 type errors in 17 package and server test files, plus 1 in `apps/web/test`.
  - Justification: the card settles the target, and the fixes are mechanical.
  - Merges first. It touches test files everywhere, so every later branch merges it in early.
- **TASK-19 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: Akashic adapter: strip URL credentials, bound `list_repos`. F5, F18.
  - Footprint: `packages/source-akashic/` only.
  - Justification: a small, disjoint fix with the approach written on the card.
- **TASK-16 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: the level-3 judge's budget, a lenient parse, a stored not-verified reason, and empty replies. F1.
  - Footprint:
    - `packages/core/src/app/{qa-judge,qa-prompts}.ts` and `packages/core/src/domain/answer.ts`;
    - `packages/llm-openai/src/adapter.ts` (empty reply, non-standard finish reasons);
    - `apps/web` chip text, if the reason is shown;
    - `apps/server/src/config.ts`, `docs/deploy.md` and the `deploy/` env and compose examples, for the configurable budget;
    - amendments to spec 007 R7 and data-model.
  - The not-verified reason is a contract that later tasks consume. TASK-16's spec lists every producer:
    - judge parse;
    - failed call;
    - deadline;
    - missing chunk;
    - startup recovery (TASK-17);
    - the web's interrupted-stream settle.
  - The reason is a required field in the type, so a producer that omits it fails to compile.
  - Justification: the replay evidence and the card settle the design.
  - Operator checkpoint OC-1 resolves the one open call.
- **TASK-17 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: level 3 never stays `running`: settle at startup, log judge store failures, refresh reloaded turns. F2, F3.
  - Footprint:
    - `packages/core/src/app/{qa,qa-recover}.ts`;
    - `apps/web/app/lib/{qa-review,qa-session}.ts`;
    - a data-model amendment in spec 007.
  - Justification: the triage decided the behaviour; the spec amendment records it.
  - Its implementation consumes TASK-16's reason field, so it dispatches only after TASK-16 merges.

**Lane 2. Start once Lane 1's TASK-16 and TASK-17 have merged. Merge in this order:** TASK-20, TASK-27, TASK-22, TASK-21.

- **TASK-20 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: Q&A stream lifecycle: an SSE heartbeat, shutdown waits for judges, and a client-abort test. F6, F7, F29.
  - Footprint: `apps/server/src/{api/qa,index,app}.ts` and the server tests.
  - Justification: copies the inventory heartbeat pattern; `qa.idle()` already exists.
  - It has no hard dependency and could start in Lane 1. It waits so that only four specs are open at once.
- **TASK-27 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: MCP parity: `citationView` for MCP, an agent freshness tool. F19, F20.
  - Footprint: `apps/server/src/mcp/tools/qa.ts` and `packages/core/src/app/qa.ts` (exports only).
  - Justification: the contract already defines the rule; `assertMayRead` exists.
- **TASK-22 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: markdown in answers: no uncited flag on headings; render or strip markdown. F10.
  - Footprint: `packages/core/src/domain/{citation-checks,sentences}.ts` and `apps/web/app/components/qa-conversation.tsx`.
  - Justification: FR-024 states the rule. Operator checkpoint OC-2 decides render or strip.
- **TASK-21 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: the LLM and context-source contracts catch up with the code. F8, F9.
  - Footprint:
    - `specs/007-cited-qa/contracts/llm-provider-port.md` and `research.md` R1;
    - `packages/core/test/contract/*`, and the contract-test harnesses in the adapter packages (`llm-*`, `source-*`), which a stricter suite can fail;
    - the `cutOff` path in `packages/core/src/app/qa.ts`.
  - It needs TASK-16's finish-reason mapping. Merges last in the lane.

**Lane 3. Start TASK-25 once TASK-17 and TASK-22 have merged. Start TASK-23 once TASK-16, TASK-17 and TASK-21 have merged. Merge in this order:** TASK-25, TASK-23.

TASK-23 waits for TASK-21 because both edit the answer loop in `qa.ts`: TASK-21 the cut-off path, TASK-23 the generator cleanup.

- **TASK-25 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: Q&A web fixes: a keyboard-reachable source link, a scoped live region, the `ask()` hang, tokens, and freshness once per answer. F15, F16, F25, F26d.
  - Footprint: `apps/web/app/components/{ds/citation-chip,qa-conversation}.tsx`, `apps/web/app/lib/qa-session.ts` and web tests.
  - Justification: the design system and FR-025 fix the target. Operator checkpoint OC-6 settles the chip's keyboard interaction.
  - Rides behind TASK-17 and TASK-22 because they share the conversation component and the session hook.
- **TASK-23 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: core robustness:
    - generator cleanup on throw;
    - schema parse on read;
    - judge writes that reapply only owned fields, with the injected clock;
    - Biome warnings;
    - a shared `pageAll`.
  - Covers F12, F13, F23, F26a and F26b.
  - Footprint: `packages/core/src/app/{qa,qa-judge,qa-recover,qa-review}.ts` and `packages/core/src/domain/answer.ts`.
  - Justification: the card names each fix.

**Lane 4, the tail. Start once TASK-23 has merged (TASK-24) and once TASK-16, 19 and 20 have merged (TASK-26).**

TASK-24 is the least urgent drift fix. TASK-26 prefers to start after TASK-14 (other sweep) merges `docs/deploy.md`. The wait is soft: if TASK-14 has not merged when TASK-26 is otherwise ready, start anyway and merge `origin/main` in when it lands.

- **TASK-24 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: retrieval budget: never drop live state silently, dedupe carried chunks, and test live-wins. F14, F26c.
  - Footprint: `packages/core/src/app/qa.ts` (allocation) and `packages/core/src/domain/{chunk,handles}.ts`.
  - Operator checkpoint OC-3 settles the budget policy.
- **TASK-26 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: config and wiring hardening:
    - auth errors;
    - a readiness check;
    - required factories;
    - no fakes in production;
    - `/v1` guidance and docs.
  - Covers F17, F22a, F22b, F26e and F27.
  - Footprint:
    - `apps/server/src/{config,qa-wiring,app}.ts`;
    - `packages/llm-openai/src/adapter.ts` and `packages/source-akashic/src/index.ts` (auth error codes);
    - `docs/deploy.md`.
  - Operator checkpoint OC-4 settles the readiness-probe shape.

**Tiers.** Tiers and model IDs come from `.claude/model-tiers.json`. `tiers.mjs --root . --check` exited 0 on 2026-12-10.

- Every task runs at `defaultTier` (sonnet). Escalating to opus is an operator checkpoint recorded before dispatch.
- Dispatch by naming the `sonnet-implementer` agent, and pass `model: sonnet` as well.
- Verify the served model from the first dispatch's transcript before any sibling dispatch.
- Record one `Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=<id from transcript>` line on the card per dispatch.

**Dispatch rules:**

- **One fresh implementer per `tasks.md` phase.**
  - Group small adjacent phases only as a recorded call.
  - The phase handoff is the spec dir, the tasks.md ticks and the branch's commits. Nothing passes between phases through chat.
- **Update the task's execution-log row at each dispatch boundary,** for example `phases: 1-2 done, 3 dispatched`.
- **Every dispatch prompt carries a turn-hygiene block:**
  - Batch independent reads and checks as parallel tool calls.
  - Keep narration between calls minimal.
  - Start every Bash command with `cd <absolute worktree path> && PATH=$HOME/.volta/bin:$PATH`.
  - Commit per task as `TASK-<n> T0xx: …` with the implementer's Co-Authored-By line.
  - Never push, never rebase, never run backlog commands.
  - Write tests first, and run them red before the change.
  - Implementer-stuck rule: the implementer may consult the advisor once after two failed attempts at the same gate or test. It reports the `Advisor:` line in its final report.
- **Implementers do not run e2e.**
  - Only the orchestrator runs the demo stack, and only one branch at a time.
  - All branches share one compose project and port 8080.

**Spec authoring:**

- The orchestrator writes each spec set with the `speckit-specify`, `speckit-plan` and `speckit-tasks` skills, inside the task worktree, on top of the claim commit.
- Pass `--number NNN` to `.specify/scripts/bash/create-new-feature.sh` so it uses the claimed number.
- Amendments to the merged spec 007 (R1, R7, data-model, contracts) ride in the same PR as the task that causes them. They are never a separate PR.

## Per-PR gates this project enforces

- **Merge-drift gate: absent** (`scripts/check-merge-drift.mjs` does not exist).
  - Raw git stands.
  - Before every PR, run `git fetch origin` and confirm the branch contains `origin/main`.
- **`pnpm check`:** lint, boundaries, tokens, typecheck, web build and vitest. Run it before every PR.
  - Once TASK-18 merges, it also type-checks test files.
  - Every later branch merges `origin/main` and fixes any new test type error it introduced.
- **`bash scripts/check-denylist.sh`:** run it before every push. It is clean on main at b4d5103.
- **CI `secrets (gitleaks)`.**
  - Answer a false positive with a `.gitleaksignore` fingerprint line and a reason comment.
  - Never rewrite history to answer one.
- **E2E.** For any PR touching `apps/web` or `apps/server`:
  - Run `pnpm exec playwright test` against a freshly built demo stack: `docker compose -f deploy/compose.demo.yaml up -d --build --wait`.
  - Run it once in light and once in dark, using a temporary config that extends `playwright.config.ts`.
  - Run `down -v` between the runs and after.
- **Real-gateway check (TASK-16 and TASK-26 only).**
  - Run the stack against the real gateway and Akashic with the saved local settings: `docker compose --env-file <root>/deploy/.env.real -f deploy/compose.demo.yaml -f <root>/deploy/compose.real.yaml up -d --build --wait`.
  - For TASK-16, record the judge results on the card: supported, unsupported and not-verified counts, and the not-verified reasons.
  - Never copy a value from `.env.real` into a tracked file, a card or a log.
- **ADR rule.**
  - A decision that changes an accepted ADR supersedes it with a new ADR (`docs/adr/README.md`).
  - TASK-16 and TASK-24 must state in plan.md whether ADR-0010 is affected. A stored not-verified reason and a live-chunk reservation are expected to extend it, not change it.
- **Re-ground.** There is no `docs/wiki/`, so no wiki re-pin is needed.

## Per-task artifacts required before PR

- [ ] `specs/NNN-<slug>/` carries a real `spec.md`, `plan.md` (constitution-checked against `.specify/memory/constitution.md`) and `tasks.md`, all committed on the task's branch. Numbers are in the state snapshot.
- [ ] The card carries its Spec marker from the claim commit (`spec-bridge:link` against the stub). Phase ACs are seeded from tasks.md before implementation dispatch.
- [ ] Each card's own acceptance criteria are ticked by evidence, not by assertion.
- [ ] One `Dispatch: tier=<tier> pinned=<model-id> served=<model-id>` line per dispatch, with `served=` read from the transcript.
- [ ] One `Advisor: phase=<checkpoint-id> served=<model-id> outcome=<adopted|diverged>` line per consult.
- [ ] Done is set only by `spec-bridge:sync`'s derived plan, run on the task branch before merge.
- **Escape lines (operator-signed only):** none.

## Concurrency & conflict doctrine

- **Hotspots:**
  - `packages/core/src/app/qa.ts`, `qa-judge.ts` and `qa-recover.ts`.
  - `packages/llm-openai/src/adapter.ts`.
  - `apps/web/app/components/qa-conversation.tsx` and `apps/web/app/lib/qa-session.ts`.
  - `apps/server/src/{index,app}.ts`.
  - `specs/007-cited-qa/` (amendments).
  - `docs/deploy.md` (shared with TASK-14).
  - Test files everywhere until TASK-18 merges.
  - `backlog/tasks/`: each task edits only its own card file.
- **No rebases, ever.** The root-guard hook forbids them repo-wide.
  - Reconcile a branch by merging `origin/main` into it.
  - PRs land with a merge commit: `gh pr merge --merge --match-head-commit <sha>`.
  - Never squash, never force-push.
- **Worktrees:**
  - Cut each at `.worktrees/task-<N>` under the orchestrating session's own worktree, from `origin/main`: `git worktree add .worktrees/task-<N> -b task-<N>-<slug> origin/main`.
  - At a session handoff, push every task branch and remove its worktree. The resuming session re-adds it under its own worktree with `git worktree add .worktrees/task-<N> task-<N>-<slug>`.
  - The root checkout is read-only and stays on `main`, fast-forwarded.
  - Run board and spec commands inside the task worktree, because board edits ride the task branch.
- **Claim before work:**
  - The first commit claims the task: card → In Progress, the stub `specs/NNN-<slug>/`, and the `spec-bridge:link` marker.
  - Push at once with `git push -u origin <branch>`.
- **A rejected push means you lost the race.**
  - Fetch, then re-read the board and `specs/`.
  - If the task or number is now taken, stop the lane and tell the operator.
  - Otherwise, merge `origin/main` into the branch and push again.
- **After every history move, re-run all gates:** `pnpm check`, the denylist check and, for app changes, e2e.
- **Before merging the next PR,** merge the new `origin/main` into it and re-run its gates.
- **A conflict with the other sweep's open PR:** the smaller PR merges first.
- **Before deleting a branch or worktree,** verify the PR merged: `gh api repos/<owner>/<repo>/pulls/<n> --jq .merged`.
- **Board cards not tied to one task** (new follow-ups, this runbook's log) land as a `board: sync` commit fast-forwarded onto `main`.
- **End the session at a lane boundary** and resume from this runbook and the board. Write a lane handoff (`templates/lane-handoff.md`) when a lane is only partly done.

## Operator checkpoints (do not proceed silently)

- **OC-0 (resolved 2026-12-10): main failed the deny-list check.**
  - The cause was the prod-deploy runbook.
  - Its own session fixed it in b4d5103, and main is clean again.
- **OC-1 (at TASK-16's spec): show the not-verified reason in the UI, or keep it in the record only.** **Decided 2026-12-10 by the operator: approved as proposed (budget 256, configurable; reason shown in the hover card).** **Native-citations call, 2026-12-10, by the operator: keep deferred.** The real-gateway run showed 5 of 55 citations not verified (about 9%), all for reason parse.
  - The orchestrator proposes:
    - a default judge budget of 256, configurable;
    - the reason in the hover card, as "not verified: <reason>".
  - Evidence from a real-gateway replay on 2026-12-10:
    - At 8 tokens, every reply was cut off.
    - At 64 tokens, the replies completed but one used 59 tokens.
    - At 256 tokens, every reply was a full word; the largest used 75 tokens.
  - After TASK-16 merges, the real-gateway counts decide whether native provider citations are revisited. That is the deferred-item trigger in the operator's local notes.
- **OC-2 (at TASK-22's spec): render markdown, or strip it.**
  - The orchestrator proposes rendering a safe subset (bold, inline code, lists) and stripping headings into section labels.
- **OC-3 (at TASK-24's spec): the live-state budget policy.**
  - The orchestrator proposes reserving up to 4 of the 16 chunk slots for live-state chunks, and recording any skipped item on the answer record.
- **OC-4 (at TASK-26's spec): the readiness-check shape.**
  - The orchestrator proposes a separate `/readyz` that probes the gateway (`GET /models`) and Akashic (`list_repos`) with a short deadline, cached for 30 s.
  - The container health check keeps using the cheap `/healthz`, so a gateway outage never restarts the container.
- **OC-6 (at TASK-25's spec): the chip's keyboard interaction.**
  - The orchestrator proposes that Enter or Space on a chip opens a focus-trapped popover with the source link, and Escape returns focus to the chip.
  - Hover keeps its current behaviour.
- **OC-5 (sign-off): merge authority.** **Granted 2026-12-10 by the operator.**
  - The orchestrator merges each sweep PR with a merge commit once CI is green and the per-task artifacts check true. It does not ask again per PR.
  - This holds only if the operator grants it at sign-off.
- **Tier escalations and lane amendments:** amend this file, record why, and tell the operator.

## Done means

- TASK-16 to TASK-27 are Done on the board, each via its own merged PR.
- `specs/010` to `specs/022`, except `specs/020` (TASK-28, another sweep), each hold spec.md, plan.md and tasks.md, and each card keeps its Spec marker. Amended 2026-12-10: TASK-24 and TASK-26 moved to 021 and 022 after TASK-28 took 020.
- Spec 007 amendments landed with their tasks: R1, R7, data-model and contracts.
- CI is green on `main`: check (including test type-checks), e2e, gitleaks and deny-list.
- The TASK-16 real-gateway counts are on its card, with the native-citations call recorded.
- `git worktree list` shows no sweep worktrees.
- This file's execution log is complete and its status is `done`.

## Execution log

| date       | task    | PR  | merge   | tokens/cost (best-effort)                                              | notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------- | ------- | --- | ------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Runbook drafted from the TASK-13 refactor triage. tiers check exit 0.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Advisor: phase=unscheduled-sweep-lanes served=claude-fable-5-2 outcome=adopted. TASK-23 now waits for TASK-21; the reason-field contract is in TASK-16; footprints completed; TASK-18 size measured; board dependencies updated; OC-6 added; judge budget proposal raised to 256 on replay evidence.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Operator signed off the lanes; OC-1 approved as proposed (judge budget 256, reason in the hover card); OC-5 merge authority granted. Execution moves to a fresh session.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Lane 1 adopted in a fresh session: runbook verified (on main, signed-off, TASK-16..27 on board); snapshot re-checked (TASK-14 PR #13 open, TASK-15 in flight); tiers check exit 0. First dispatch's transcript served claude-sonnet-5-5. Specs 010–013 were hand-authored to the speckit template shape, not through the speckit skills or `create-new-feature.sh --number`; all three artifacts exist for each.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Advisor: phase=unscheduled-spec-011-review served=claude-fable-5-2 outcome=adopted. Spec 011 fixed before dispatch: deadline vs call-failed, per-phase gates, required web reason type, invariant wording, empty-reply contract note; TASK-18 merged before TASK-16 dispatch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-12-10 | TASK-18 | #15 | 66729b2 | ~97k subagent tokens (1 dispatch)                                      | Spec 010. phases 1-3 one dispatch (recorded grouping). 17 package/server + 1 web test type errors fixed; dist byte-identical. Merged origin/main (TASK-14) in before merge; e2e light/dark 12/12 locally, CI green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-12-10 | TASK-19 | #14 | 1ca9089 | ~85k subagent tokens (1 dispatch)                                      | Spec 013. phases 1-2 one dispatch (recorded grouping). URL-parser link base; list_repos 2 s bound, 30 s failure cache, shared call. Merged origin/main (TASK-18) in; new test type-check clean; CI green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-12-10 | TASK-16 | #16 | cc2a682 | ~308k subagent tokens (3 dispatches: phases 1-2, 3, 4-5)               | Spec 011; spec 007 R7, data-model, qa-surfaces, llm-provider-port amended. e2e light/dark 12/12. Real gateway: 55 citations, 41 supported, 9 unsupported, 5 not-verified (all parse); was about half before. Native-citations revisit: not indicated by these counts; operator's call. deploy/ examples left untouched (compose.yaml was TASK-14's).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-12-10 | TASK-17 | #17 | 44e5e6f | ~183k subagent tokens (2 dispatches: phases 1-2, 3-4)                  | Spec 012; spec 007 data-model start-up sweep amended. Dispatched after TASK-16 merged. The phase 3-4 implementer skipped the red-first step; the orchestrator verified afterwards that the 3 polling tests fail against the pre-change sources. e2e light/dark 12/12; CI green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Lane 1 complete: TASK-18, 19, 16, 17 merged in runbook order, all Done via spec-bridge sync, Spec markers present, worktrees and branches removed. Session ends at the Lane 1 boundary. Lane 2 (TASK-20, 27, 22, 21) is unblocked; OC-2 is asked at TASK-22's spec. Open: OC-1's native-citations call (counts on TASK-16), and TASK-26's deploy/ example recheck now that TASK-14 has merged.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Lane 2 started in the same session on the operator's word, relayed by the parent session ("start Lane 2 in the sweep session"). OC-2 was asked of the operator at TASK-22's spec, who chose to render a safe subset. Specs 014–017 were hand-authored like Lane 1's. All four tasks were developed in parallel worktrees.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-12-10 | TASK-20 | #18 | c34c673 | ~99k subagent tokens (1 dispatch)                                      | Spec 014. Phases 1-3 ran as one dispatch (recorded grouping). Shared HEARTBEAT_MS; the Q&A SSE stream sends a heartbeat; shutdown drains the gate and the Q&A service within the grace period; a client-abort test was added. Red runs recorded on the card. e2e light/dark 12/12; CI green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-12-10 | TASK-21 | #19 | 76d0047 | ~113k subagent tokens (1 dispatch)                                     | Spec 015; spec 007 llm-provider-port, research R1 and data-model amended. The LLM suite now asserts stopReason and accepts a finish without [DONE]. withDeadline now tells rejection from timeout. Abstentions carry cutOff. T004 proved each new check with a temporary break; T005 ran 4 tests red. Deviation: the real source adapters reject at the deadline they are given, so the slow tests give the adapter a far deadline. **Merged out of order:** PR #19 was merged at 04:36Z under the operator's account, outside this session, before TASK-27 and TASK-22. Its content is independent of theirs.                                                                                                                                                                                                                                             |
| 2026-12-10 | TASK-27 | #20 | c89b314 | ~101k subagent tokens (1 dispatch)                                     | Spec 017; spec 007 qa-surfaces amended. ask_question now uses core citationView. New read-only MCP tool get_answer_freshness. Freshness tests ran red; the parity test is a characterization test. e2e light/dark 12/12. Also merged outside this session (04:36:29Z, at 66fca87), 13 s after PR #19. CI was green on that head.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-12-10 | TASK-22 | #21 | 385a5ef | ~196k subagent tokens (2 dispatches: phase 1, phase 2 plus T007-T008)  | Spec 016; OC-2 is in effect as the safe subset. Bold, code and lists render; headings become section labels and are never flagged uncited; e.g. no longer splits a sentence; no HTML and no links render from model text. The orchestrator accepted two implementer judgement calls (recorded on the card). Merging main conflicted with TASK-21 in qa.ts and qa-abstain.test.ts; the orchestrator resolved both as a union. e2e light/dark 12/12; CI green.                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Lane 2 complete: TASK-20, 27, 22 and 21 are merged and Done via spec-bridge sync. Worktrees and branches are removed. The planned merge order held only for TASK-20 and TASK-22: TASK-21 and TASK-27 were merged outside this session. The session ends at the Lane 2 boundary. Still open: OC-1's native-citations call and TASK-26's deploy/ example recheck.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Lane 3 started in the same session on the operator's word, relayed by the parent session ("start Lane 3 in the sweep session"). OC-6 was asked of the operator at TASK-25's spec: popover on Enter/Space, as proposed. Advisor: phase=unscheduled-spec-018-019-review served=claude-fable-5-2 outcome=adopted. Both specs were amended before dispatch: hover-only card, a per-turn announce node, recovery skipping invalid records, a stream-close test seam, and e2e added for TASK-23. Footprint additions: `tokens.css` `@theme` (TASK-25); `qa-records.ts` and one `apps/server/src/index.ts` log line (TASK-23). Main's CI was red at 2e90c65 because the Lane 2 log rows were not Biome-formatted; fixed at 2554d48. Spec 020 was taken by TASK-28 (another session), so TASK-24 needs a new number.                                               |
| 2026-12-10 | TASK-25 | #23 | edccb7f | ~191k subagent tokens (2 dispatches: phase 1, phase 2 plus T009)       | Spec 019; OC-6 in effect. The chip opens a modal, labelled, focus-trapped popover; the hover card opens on pointer only; the answer is no longer `aria-live`; status lines and one per-turn announce node are live; `ask()` rejects on an early stream end; freshness loads once per answer; tokens replace arbitrary values except two commented ones. Recorded deviation: the inline `var()` token styles stay (the `status-badge` pattern). Red runs: 7, 4, 1 and 1 failures before their fixes. e2e light/dark 12/12; CI green. Main was merged in twice (TASK-28, then a board sync) before the merge.                                                                                                                                                                                                                                                |
| 2026-12-10 | TASK-23 | #24 | 11e674c | ~204k subagent tokens (2 dispatches: phase 1, phase 2)                 | Spec 018; spec 007 data-model amended. The model stream is returned on every exit. Answer records are parsed on read with defaults; malformed records throw naming their id, except start-up recovery, which skips and counts them (`invalid` in the server log). The judge retry re-applies its mutation to the stored record and uses the injected clock. One `pageAnswers` helper; Biome warnings cleared. Red runs: 2/4, 5/7 and 2 failures; the passing tests are characterization tests (on the card). e2e light/dark 12/12; CI green on the tree combined with TASK-25.                                                                                                                                                                                                                                                                             |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Lane 3 complete: TASK-25 and TASK-23 merged in runbook order (this session merged both), both Done via spec-bridge sync, worktrees and branches removed. The session ends at the Lane 3 boundary. Lane 4 (TASK-24, TASK-26) is unblocked; OC-3 is asked at TASK-24's spec and OC-4 at TASK-26's. TASK-24 needs a spec number other than 020 (TASK-28 holds it). Still open: OC-1's native-citations call.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Lane 4 started in the same session on the operator's word ("start Lane 4 in the sweep session"). OC-3 and OC-4 were asked of the operator at spec time, and both were approved as proposed. TASK-24 and TASK-26 renumbered to 021 and 022 (TASK-28 took 020); the spec-number table and "Done means" are amended. Advisor: phase=unscheduled-spec-021-022-review served=claude-fable-5-2 outcome=adopted. Spec changes before dispatch: dedupe against kept carried chunks only; the live-wins test runs under budget pressure; `/readyz` is single-flight; an HTTP stub for the Akashic 401 test; the deploy/ compose recheck (`IP_QA_JUDGE_MAX_TOKENS`) added to TASK-26; a real-services `/readyz` check added. Merge order recorded: TASK-24, then TASK-26 (both touch `qa.ts`).                                                                       |
| 2026-12-10 | TASK-24 | #25 | 0824aea | ~286k subagent tokens (3 dispatches: phase 1, phase 2, e2e step 5 fix) | Spec 021; spec 007 FR-013 and data-model amended. OC-3 is in effect: up to 4 slots reserved for live chunks; `budgetSkipped` on the answer record (default `[]`); a document chunk equal to a kept carried chunk is not re-added. The live-wins prompt test fails with the reservation reverted. The first e2e run failed 2/12 (light and dark) at step 5, which required the follow-up to re-add the runbook under a new handle; the follow-up now cites only the carried handle, consistent with spec 007's quickstart wording. The orchestrator caught a second e2e assertion that would have failed before it ran. e2e light/dark 12/12; CI green.                                                                                                                                                                                                     |
| 2026-12-10 | TASK-26 | #26 | ce442dc | ~250k subagent tokens (2 dispatches: phase 1, phases 2-3)              | Spec 022; spec 007 provider and source contracts amended. OC-4 is in effect: `/readyz` probes the gateway (`GET /models`) and Akashic (`list_repos`), 2 s deadline, 30 s cache, single-flight, check words only, no session; `/healthz` stays the container health check. 401/403 map to `Forbidden` in both adapters; production refuses the fake LLM and the fake source; `IP_LLM_URL` ending in `/chat/completions` is refused; factories are required. Merged origin/main after TASK-24 with no conflicts; the first `pnpm check` on the merged tree hit a testcontainers port-binding timeout (environment), and the re-run was green. e2e light/dark 12/12 before and after the merge. T014: `/readyz` on the real-services overlay returned 200 with gateway ok and akashic ok. Known gap: the Akashic refusal is tested at connect only. CI green. |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Lane 4 complete: TASK-24 and TASK-26 merged in the recorded order; CI green on main at ce442dc; both worktrees and branches removed after the merges were verified. Done means checked: TASK-16 to TASK-27 Done, each via its own PR; specs 010 to 022 (020 is TASK-28's) each hold spec.md, plan.md and tasks.md, and each card keeps its Spec marker; spec 007 amendments landed; no sweep worktrees remain. One line is not met: the native-citations call (OC-1) is the operator's and is still open, so the status stays `signed-off`. Notes: `qa-debt-sweep-lane4.md` in the session's shared notes folder.                                                                                                                                                                                                                                          |
| 2026-12-10 | (sweep) | —   | —       | —                                                                      | Sweep closed. All 12 tasks Done via merged PRs #14 to #26; CI green on main at 023181a. Operator decided native provider citations stay deferred: 9% not verified, all parse, so the revisit trigger did not fire. The parse residue is a prompt-tuning candidate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
