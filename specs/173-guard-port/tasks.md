# Tasks: Guard port

Plan: contracts `guard.ts`; core `ports/guard.ts`, `app/guard/{chain,llm-judge,taint}.ts`, `qa-tools.ts`
and the chat turn, plan record and gate approval paths, authz context; packages `guard-heuristic`,
`guard-http-classifier`, `guard-fake` (each with contract tests from one shared suite);
`packages/gateway` (`GatewayGuardPort` in relay); `apps/server` config and wiring; web plan block,
plan page, tool part; `evals/guard/` and `eval:guard`; docs.

## Phase 1: Port and adapters

- [x] T001 Contracts schemas and core `GuardPort`; shared adapter contract-test suite (D1)
- [ ] T002 `guard-fake` and `guard-heuristic` with rule file and tests (D2)
- [ ] T003 `guard-http-classifier` with injected fetch, thresholds, timeout (D2)
- [ ] T004 `llm-judge` with the `guard` model role (falls back to `judge`) (D2)
- [ ] T005 Chain: order, worst verdict, chunking with span mapping, per-stage fail modes, timeouts; config `IP_GUARD*` zod-checked with doc-page errors (D3, D4)

## Phase 2: Screening and taint

- [ ] T006 Turn taint and the four core stages in the chat loop (D5, D7, SC1, SC2)
- [ ] T007 Gateway screening of relayed tool results; `_meta` on flag, `guard.blocked` on block; audit (D6, SC1)
- [ ] T008 Taint on audit rows, tool parts, plans, and `context.taint` to Cedar (D7, SC2)
- [ ] T009 Full approval for tainted plans across chat block, approve-and-run, batch approval and the API (D8, SC3)

## Phase 3: Evals, UI, docs

- [ ] T010 `evals/guard` corpus, `eval:guard` with Wilson intervals, CI thresholds, Settings row (D9, SC4)
- [ ] T011 UI: Flagged mark on tool parts, reasons on the plan page, guard-off note in Settings (D7, D8, SC5)
- [ ] T012 Docs: help page, adapter pages, layer page (D10)
