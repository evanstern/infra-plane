# Implementation Plan: Executable runbooks

**Spec:** 118 · **Card:** TASK-77 · **ADR:** 0074

| Layer | Where | Change |
| ----- | ----- | ------ |
| Contracts | `packages/contracts/src/runbooks.ts`, `timeline.ts` | parsed runbook, run and step views, requests; timeline kind `runbook.run` |
| Documents | `packages/core/src/app/documents.ts` | `listRunbooks()` searches the runbook word and the `infra-plane` fence word (D8) |
| Parser | `packages/core/src/app/runbooks/parse.ts` | pure: cells, params, `{{name}}` substitution, invalid blocks with reasons (D1, D3) |
| Run service | `packages/core/src/app/runbooks/service.ts` | `runbook-run` record; steps through `invokeOperation`; preview and confirm for writes; plan wait and settle; pinning; audit `runbook.run.started` and `.finished` (D4 to D6, D9) |
| Operations | `packages/core/src/app/operations/runbooks.ts`, `invoke.ts` | three reads in the default set, three record writes operator-only (D7); `invokeOperation` takes `targetExtra` (run id in the audit target) and `onOutcomeEntry` |
| Records | `ports/record-store.ts`, `startup-checks.ts`, `apps/server/src/record-types.ts` | record type `runbook-run`, compare-and-set |
| Timeline | `timeline-audit.ts`, `packages/ui` timeline row | one item per finished run |
| API | `apps/api/src/api/runbooks.ts` | list, get, runs, start, step, skip under `/api/runbooks` |
| Wiring | `apps/server/src/app.ts`, `env.ts` | one service over the store, documents and the registry |
| Demo | `packages/source-fake/src/demo.ts` | "Runbook: snapshot a VM": params, two reads, a snapshot plan on stopped VM 9004, one invalid block (D10) |
| Web | Agents Runbooks section, `/agents/runbooks/:id`, Run dialog, VM and service Docs tabs | step rows use the spec 039 tool row |
| Docs | `docs/runbooks.md`, ADR-0074 | cell syntax, params, what a cell may run |
| Tests | core parser and service, API walk, web pages, tool-set counts and MCP goldens, `e2e/runbooks.spec.ts` | SC1 to SC9 |

Interpretations: a whole-placeholder value that resolves to a whole number becomes a number so
integer fields can be filled; `entity` and `vmid` need no declaration; a step that writes (record
or change) previews until confirmed; a step that cannot run is recorded as `skipped`; the Timeline
shows a run when it finishes.
