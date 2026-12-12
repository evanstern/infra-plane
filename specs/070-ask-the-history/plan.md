# Implementation Plan: Ask the history

**Spec:** 070 · **Card:** TASK-50

| Layer | Where | Change |
| ----- | ----- | ------ |
| Port | `packages/core/src/ports/forge-history.ts`, ports index | `ForgeHistoryPort`, commit and pull-request types (zod in contracts if they cross the wire) |
| Core app | `packages/core/src/app/history-source.ts` | `ContextSourcePort` over the port (D3, D8): search fan-out, fetch by `commit:<repo>@<sha>` / `pr:<repo>#<n>` ids, versions, cache, rate-limit handling |
| Adapters | `packages/forge-github`, `packages/forge-fake` | GitHub REST client (fetch, deadline via AbortSignal, base URL); fake with demo data; contract tests on recorded fixtures with placeholder names |
| Server | `apps/server/src/config.ts`, a `history-wiring.ts`, qa wiring | `IP_HISTORY_REPOS`, `IP_GITHUB_TOKEN` (secret, redacted), `IP_GITHUB_API_URL`; register the `history` source; fake under `IP_FAKE_SOURCE` |
| Assist | the entity Changes-tab profile | suggestion chip and source routing (D7) |
| Evals | `evals/golden/demo.json` | one history case |
| Docs | sources doc, `docs/deploy.md` variables | setup steps and token scopes |
| Tests | unit, contract, server, e2e `e2e/history.spec.ts` | demo answer cites a PR and a commit |

Follow existing source packages (`packages/source-akashic`, `packages/source-fake`) for
package layout, and the deployment-doc style of earlier specs.
