# Implementation Plan: Eval task cases graded on end state, with pass^k

**Spec:** 170 · **Card:** TASK-196 · **Needs:** TASK-195 (ADR-0127 Accepted)

| Layer      | Where                                                                  | Change                                                                                   |
| ---------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Contracts  | `packages/contracts/src/evals.ts`                                       | case union (`answer` / `task`), assertions, minefields, trial scores, task totals, thresholds, `eval-transcript` record (D1, D2, D4–D8) |
| Core       | `packages/core/src/app/evals/` (`task-runner.ts`, `task-score.ts`, `pointer.ts`, runner and service integration); `packages/core/src/ports/task-world.ts` | `TaskWorldFactory` port, trial loop, assertion and minefield grading, metrics, transcript records (D3–D8) |
| Fakes      | `packages/hypervisor-fake` (snapshot), `packages/mcp-upstream-fake` if needed, `packages/llm-fake/src/demo.ts` | `snapshot()` of observable state; scripted demo rules for the three task cases (D4, D10)  |
| Server     | `apps/server/src/task-world.ts` (new), `eval-demo.ts`, `eval-demo-cli.ts`, evals wiring        | world factory over `store-memory` + fakes with the configured model, fake-only check (D3, D9) |
| API / web  | the Settings > Answer quality route and component                       | task metrics per case, Transcript link with formatted JSON (D9)                           |
| Golden set | `evals/golden/demo.json`, `demo.thresholds.json`                        | three task cases; thresholds (D7, D10)                                                     |
| Docs       | `evals/README.md` (new), the help note for Answer quality, `docs/architecture/layers/evaluation.md` built-today line | D11                                                                                       |
| Tests      | core unit tests; server test for the world factory and eval:demo; e2e for the Transcript link if the app runs locally | SC1–SC5                                                                                   |

Notes: reuse the existing answer runner's bounding (concurrency, deadline, cancel) for trials. A
task world is built per trial and closed after it, so fakes never share state across trials. The
audit rows of a task world come from its own memory store, never the deployment's chain.
