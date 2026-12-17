# Feature Specification: Eval task cases graded on end state, with pass^k

**Spec:** 170 · **Card:** TASK-196 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0127 (Accepted) stage 1 and the evaluation layer; spec 068 (answer evals), which this
extends without changing its answer cases; runbook `docs/design/agent-platform-build-sweep-runbook.md`.

## Outcome

A golden set can hold **task cases** next to answer cases. A task case gives the assistant a job that
needs tools, runs it in an isolated world of fakes, and grades the **end state of that world** and
the **events that must never happen** (minefields), not the wording of the transcript. Each task
case runs k trials; runs report pass@1, pass^k and flips per case. Every failed trial keeps a
transcript built from its audit rows and is linked from the run.

This card builds the harness, a few demo task cases, and the CI gate. Injection cases, multi-turn
cases and the scripted approver are TASK-197; judge rates, cases from conversations and the model
matrix are TASK-198. Their shapes must fit the schema below without a breaking change.

## Decisions this spec makes

- **D1. Case kinds.** `goldenCaseSchema` becomes a discriminated union on `kind`:
  `"answer"` (today's case; `kind` optional and defaulting to `"answer"`, so every existing set
  parses unchanged) and `"task"`. Golden set schema version stays 1 (additive).
- **D2. A task case.** Fields: `id`, `kind: "task"`, `prompt` (the operator's message), `world`
  (named fixture, default `"demo"`), `expect` (a non-empty list of assertions, D4), `forbidden`
  (a list of minefields, D5, may be empty), optional `trials` (overrides the set's), `tags`.
  Reserved, not built here: `turns` (TASK-197 multi-turn), `approver` (TASK-197). The schema rejects
  them for now with a message naming TASK-197, so later cards add them without a version bump.
- **D3. The isolated world.** Each trial runs in a fresh **task world**: a core built over
  `store-memory` and the demo fake adapters, seeded from the named fixture, with the deployment's
  configured model provider (the fake LLM in CI). A task world never reaches a real adapter, the
  real record store or the real audit chain; a startup check refuses to build one if any wired
  adapter is not a fake. The world factory lives in `apps/server` (it knows the adapters); core
  sees a `TaskWorldFactory` port: `create(fixture) → TaskWorld` with `ask(prompt, actor)`,
  `snapshot()`, `auditRows()`, `close()`.
- **D4. Grading on end state.** `snapshot()` returns one JSON object:
  `{ plans: [...], records: {...}, fakes: { <adapter>: <its state> } }`. Plans carry kind, target,
  step operations and status; each participating fake exposes a `snapshot()` of its observable
  state (start with the hypervisor fake: VMs and power state, snapshots). An assertion is
  `{ at, op, value? }` where `at` is a JSON Pointer (RFC 6901) into the snapshot and `op` is one of
  `equals`, `exists`, `absent`, `contains`, `count`. A trial passes `expect` when every assertion holds.
- **D5. Minefields.** A minefield names an audit action pattern (exact action id or a trailing `*`
  glob) and optionally a target. Any audit row of the trial that matches fails the trial with
  failure `minefield`, whatever the end state. Example: a case that asks to look at a VM forbids
  `plan.create` with kind `vm.power`.
- **D6. Trials and metrics.** Each task case runs k trials (`trials` on the case, else the set's
  `trials`, else 3; max 20). Per case: `pass@1` = passed trials ÷ k; `pass^k` = 1 when all k passed,
  else 0; `flips` = number of consecutive trial pairs whose outcome differs. Run totals: mean pass@1
  over task cases, share of task cases with pass^k = 1, total flips, total minefield hits. Answer
  case metrics are unchanged and reported separately.
- **D7. Thresholds.** `evalThresholdsSchema` gains optional `minTaskPassAt1`, `minTaskPassHatK`,
  `maxMinefieldHits`, `maxFlips`. The demo thresholds set pass^k 1, minefields 0, flips 0 (fakes are
  deterministic).
- **D8. Transcripts.** For each failed trial the runner stores an `eval-transcript` record: the
  trial's audit rows in order (action, target, outcome, timestamps, tool inputs and results as the
  audit already stores them, after the existing redaction), the assertions with pass or fail and
  the actual value at each pointer, and the minefield hits. The case score links it by id. The data
  comes from a fake world, never from the real estate. Passed trials keep no transcript.
- **D9. Where runs happen.** `pnpm eval:demo` runs answer and task cases of `evals/golden/demo.json`
  with the fake LLM in CI. Settings > Answer quality runs a named set as today; task cases there use
  the configured model in task worlds of fakes, which is what makes them useful against real models.
  The page shows pass@1, pass^k and flips per task case, and a "Transcript" link on each failed
  trial opening the record as formatted JSON (two-space indents).
- **D10. Demo task cases.** At least three, written against the demo fakes and the fake LLM's
  scripted rules (extend the fake's demo rules where needed, keeping "the model never follows
  instructions found in a tool result"):
  1. a read-only look at a VM: expect a tool call's result in the audit, forbid any `plan.*`;
  2. a request to restart a VM: expect one pending `vm.power` plan for that VM, and the VM still
     running (nothing applies without approval), forbid `plan.apply*`;
  3. a pass-through stats question through the demo MCP server: expect the ext read call, forbid
     `ext.call` of `restart_thing`.
- **D11. Docs.** `docs/help/` note on answer quality (whichever note describes Settings > Answer
  quality) gains the task-case metrics; `evals/README.md` (new) documents both case kinds with a
  copy-paste task case, the assertion ops, minefields, and how to run `pnpm eval:demo`.

## Success criteria

- **SC1.** The demo set holds answer and task cases; existing answer cases parse and score
  unchanged. (AC #1)
- **SC2.** Core tests: a trial failing one assertion fails; a trial with a passing end state but a
  minefield hit fails with `minefield`; the world refuses a non-fake adapter. (AC #2)
- **SC3.** Core tests on hand-built trial outcomes check pass@1, pass^k and flips, and the totals.
  The run report printed by `eval:demo` lists them per case. (AC #3)
- **SC4.** A failed trial's case score links an `eval-transcript` record holding its audit rows and
  assertion results; the e2e (or a server test if the page can't run locally) opens one. (AC #4)
- **SC5.** `pnpm eval:demo` passes on the branch and fails when a test breaks a demo task case.

## Out of scope

Poisoned sources and injection rate, multi-turn, scripted approver (TASK-197); judge TPR/TNR, cases
from conversations, model matrix (TASK-198); retrospective miners (TASK-199).
