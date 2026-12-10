# Chat stack and monorepo migration: TASK-31 to TASK-36 — sweep runbook (2026-12-10)

**You (the session reading this) are the ORCHESTRATOR** for the tasks below.

- Run each task through the project's full PDLC: spec, link, worktree, delegated implementation, PR, merge.
- Direction is decided, so do not re-litigate it. These sources win:
  - ADR-0018, ADR-0019, ADR-0020 and ADR-0021;
  - the decision record `docs/decisions/task-30-chat-stack-and-monorepo.md`;
  - the cards TASK-31 to TASK-36.
- The plan of record is the board. This file carries only ordering, doctrine and the log.

**Status:** in progress · operator sign-off on the runbook: 2026-12-10 (operator, decision card: "Sign off, Claude merges when green"; OC-1 and OC-2 answered)

## Read first (in this order)

1. `AGENTS.md`: PDLC rules, model tiers, infra-plane project rules.
2. ADR-0018 to ADR-0021, then ADR-0005, ADR-0010 and ADR-0012, which they build on.
3. `docs/decisions/task-30-chat-stack-and-monorepo.md`.
4. `backlog task list --plain`, because other sessions move it while you work.
5. The task you are about to execute: `backlog task view TASK-<n> --plain`.

## State when this runbook was written (2026-12-10, main at e9574d6)

- **Done already:** TASK-30 merged as PR #28. The four ADRs are Accepted.
- **In flight in other sessions:** TASK-15 (Proxmox live suite, spec 009) is waiting on the
  operator. It touches `packages/hypervisor-proxmox` only. Expect its merge; do not duplicate it.
- **Queued (this runbook's scope):** TASK-31, 32, 33, 34, 35. TASK-36 is prepared here and
  handed to design rounds (OC-3).
- **Spec numbers:** 009 is held by TASK-15. Planned numbers:

  | Task    | Spec | Task    | Spec |
  | ------- | ---- | ------- | ---- |
  | TASK-31 | 024  | TASK-34 | 027  |
  | TASK-32 | 025  | TASK-35 | 028  |
  | TASK-33 | 026  | TASK-36 | 029  |

  Check each number against `origin/main` before claiming it, and renumber on a collision.

## Execution order (one lane, serial)

The cards allow TASK-32 and TASK-33 to run in parallel. This sweep runs every task serially
instead, for two reasons:

- Every task after TASK-31 moves files that the next task also moves. Serial merges mean no
  task rebases a file move over another file move.
- The cloud session that runs this sweep can push to one branch only (OC-1).

**Order:** TASK-31, TASK-32, TASK-33, TASK-34, TASK-35. Each starts when the one before it has
merged.

- **TASK-31 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: Turborepo over the pnpm workspace. ADR-0020 item 1.
  - Footprint: root `package.json` scripts, new `turbo.json`, every package's `package.json`
    scripts, `vitest.config.ts` and `tsconfig.test.json` split per package,
    `.github/workflows/ci.yml`, `.gitignore`, `Dockerfile` only if the build command changes.
  - Must hold: `pnpm check` still runs every gate it runs today (lint, boundaries, tokens,
    typecheck including test files, web build, tests). The same test count passes before and
    after; the spec records the count.
  - Justification: mechanical, with the target written in the ADR.
- **TASK-32 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: `packages/contracts`. ADR-0021.
  - Footprint: new `packages/contracts`; `packages/core` domain types that are wire shapes
    (`domain/answer.ts`, `ports/errors.ts` stays); `apps/server/src/api/*` request parsing and
    error responses; `apps/server/src/mcp/tools/*` schemas; `apps/web/app/lib/{api,qa-stream,qa-review,qa-freshness}.ts`;
    `scripts/check-boundaries.mjs`; contract documents under `specs/007-cited-qa/contracts/`.
  - The spec settles, before dispatch: the list of public error codes with status and
    retryable flag, and the map from each `PortErrorCode` and each existing HTTP error to a
    code. The implementer does not choose codes.
  - Must hold: the Q&A stream's wire format does not change in this task. Only where its types
    are declared changes. HTTP error bodies do change, to the ADR-0021 envelope; the spec lists
    every endpoint affected, and the web's `ApiError` reads the new envelope in the same PR.
- **TASK-33 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: `packages/ui` and `packages/config`. ADR-0019, ADR-0020.
  - Footprint: `apps/web/app/components/{ui,ds}/*`, `apps/web/app/styles/*`,
    `apps/web/app/lib/utils.ts`, `apps/web/components.json`, `apps/web/vite.config.ts`,
    `tsconfig.base.json`, `biome.json`, `scripts/check-tokens.mjs` paths, web tests that import
    the moved components.
  - Must hold: no visual change. `pnpm tokens` passes. The e2e suite passes unchanged in CI.
  - No AI Elements pattern is copied in this task. That is TASK-36.
- **TASK-34 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: split `apps/server` into `apps/api`, `apps/mcp` and the composition root.
    ADR-0020 items 2 to 4.
  - Footprint: all of `apps/server/src`, `apps/server/package.json`, new `apps/api` and
    `apps/mcp`, `Dockerfile` copy paths, `scripts/demo-*.mjs` import paths, server tests.
  - Must hold: one process, one image, Hono. No route, tool or behaviour changes. The image
    still starts with `node apps/server/dist/index.js`.
- **TASK-35 (sonnet · model claude-sonnet-5-5, fallback claude-sonnet-5).**
  - Scope: `POST /api/qa/turns` emits the UI message stream protocol. ADR-0018.
  - Footprint: `apps/api` Q&A route and a new emitter; `packages/contracts` stream schemas;
    `apps/web/app/lib/qa-stream.ts`, reduced to an adapter that reads the new chunks into the
    existing turn state; `specs/007-cited-qa/contracts/qa-surfaces.md`; Q&A e2e tests.
  - Must hold: the chat screen looks and behaves as it does today. `useChat` and the removal
    of `qa-stream.ts` belong to TASK-36. MCP output is unchanged (spec 017). The spec 014
    lifecycle tests (heartbeat, drain, client abort, cut-off) pass against the new format.
  - Whether answer prose also travels as `text-*` chunks is OC-4.

**TASK-36** (rebuild the chat screen on `useChat` and AI Elements) is not swept. See OC-3.

**Tiers.** Tiers and model IDs come from `.claude/model-tiers.json`.

- Every task runs at `defaultTier` (sonnet). Escalating to opus is an operator checkpoint
  recorded before dispatch.
- Dispatch by naming the `sonnet-implementer` agent, and pass `model: sonnet` as well.
- Record one `Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=<id>` line on the card per
  dispatch. On this host the subagent transcript is not readable from disk, so `served=` is
  taken from the implementer's own report, and the card's notes say so (as on TASK-30).

**Dispatch rules:**

- One fresh implementer per `tasks.md` phase. Group small adjacent phases only as a recorded call.
- The phase handoff is the spec dir, the `tasks.md` ticks and the branch's commits.
- Every dispatch prompt says: work only in the named worktree; commit per task as
  `TASK-<n> T0xx: …`; never push, never rebase, never run backlog commands; write tests first
  where the task changes behaviour; for a pure move, run the existing tests before and after.
- Implementers do not run e2e. CI runs it on every PR.

**Spec authoring:** the orchestrator writes each spec set with the `speckit-specify`,
`speckit-plan` and `speckit-tasks` skills, inside the task worktree, on top of the claim commit.

## Per-PR gates this project enforces

- **`pnpm check`** before every PR. After TASK-31 it runs through Turborepo.
- **`bash scripts/check-denylist.sh`** before every push.
- **Branch contains `origin/main`** before every PR (`git fetch origin` first).
- **CI:** `check`, `e2e`, `secrets (gitleaks)` and the deny-list scan must all be green.
- **Wiki re-ground:** `docs/wiki/` does not exist, so there is nothing to re-pin.
- **Board:** the card carries its plan, its dispatch lines, its AC ticks and its final summary
  on the task's branch before the PR is marked ready.

## Operator checkpoints (do not proceed silently)

- **OC-1. Branch and lane shape.** This cloud session may push only to
  `claude/project-thread-o9bi5v`. Each task therefore uses that branch name, restarted from
  `origin/main` after the previous PR merges, in a worktree named `.worktrees/task-<n>`. This
  departs from the `task-<n>-<slug>` branch naming in `AGENTS.md`. One task, one PR still
  holds. Signing off this runbook accepts the departure.
- **OC-2. Merge authority.** Either the orchestrator merges each PR once all four CI checks
  are green, or the operator reviews and merges each PR. Asked at sign-off.
- **OC-3. TASK-36 goes to design rounds.** Its layout is the operator's pick, so a sweep
  cannot start it. When TASK-35 merges, the orchestrator stops and proposes the first round.
- **OC-4. Text chunks.** TASK-35's spec proposes sentence-level `data-sentence` parts only,
  with no `text-*` chunks, because levels 1 and 2 gate each sentence before display
  (ADR-0010). If the spec work finds that AI Elements' Message pattern needs text parts, the
  orchestrator stops and asks before dispatch.
- **OC-5. Error-code list.** TASK-32's spec carries the full public code list. The orchestrator
  shows the list to the operator before dispatch; silence is not approval.
- **Tier escalation** to opus, for any task, is a checkpoint recorded on the card first.
- **A gate that cannot be made green without changing behaviour** stops the task. The
  orchestrator reports; it does not skip, disable or loosen the gate.

## Done means

- TASK-31 to TASK-35 are Done on `main`, each through one merged PR with green CI.
- TASK-36 has a design-rounds proposal in front of the operator.
- The execution log below has a row per task.

## Execution log

| Task    | Spec | Branch state                     | Dispatch                                                    | PR  | Merged     | Notes                                                                                   |
| ------- | ---- | -------------------------------- | ----------------------------------------------------------- | --- | ---------- | --------------------------------------------------------------------------------------- |
| TASK-31 | 024  | merged                           | sonnet (phases 1-4, grouped), haiku x2 (review fix, CI fix) | #29 | 2026-12-10 | CI totals equal main: 1028 passed, 4 skipped                                            |
| TASK-32 | 025  | merged                           | sonnet x3 (phase 1; phase 2; phases 3-4 grouped)            | #31 | 2026-12-10 | OC-5 answered: list approved, kebab-case. CI: 1155 passed, 4 skipped. Follow-up TASK-37 |
| TASK-33 | 026  | spec written, phase 1 dispatched |                                                             |     |            |                                                                                         |
| TASK-34 | 027  | not started                      |                                                             |     |            |                                                                                         |
| TASK-35 | 028  | not started                      |                                                             |     |            |                                                                                         |
