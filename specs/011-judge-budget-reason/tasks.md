# Tasks: Level-3 judge — budget, lenient parse, stored not-verified reason

**Input**: `specs/011-judge-budget-reason/` (spec.md, plan.md)

**Tests**: written first and run red; vitest per package. E2E and the real-gateway run are the orchestrator's.

## Phase 1: Core — reason type, budget, parse, producers (US1, US2, US3 core side)

- [x] T001 Add failing tests: `parseJudgeVerdict` leading-word cases from spec US2; judge uses `maxTokens` 256 by default and the option when set; each judge producer stores its reason (`parse`, `call-failed` for a call that rejects before the deadline, `deadline` for a call still open or aborted at the deadline, `missing-chunk`); `stopped` answers store `stopped`; recovery stores `interrupted`; supported/unsupported/checking carry `null`, in `packages/core/test/{qa-judge,qa-answer,qa-restart}.test.ts`
- [x] T002 Add `LEVEL3_REASONS`, `Level3Reason` and `CitationEntry.level3Reason` (schema default null) in `packages/core/src/domain/answer.ts`; export from the core index
- [x] T003 Make `parseJudgeVerdict` accept the leading word, in `packages/core/src/app/qa-prompts.ts`
- [x] T004 Add `JUDGE_MAX_TOKENS`, `JudgeDeps.maxTokens`, reasons and the `failed` set in `packages/core/src/app/qa-judge.ts`
- [x] T005 Set `level3Reason` at release and in `stopped()`, add `judgeMaxTokens`, `verdict.reason` and `CitationView.level3Reason` in `packages/core/src/app/qa.ts`; set `interrupted` in `packages/core/src/app/qa-recover.ts`; add `level3Reason` to `packages/core/src/app/qa-review.ts` views
- [x] T006 Core tests pass; `pnpm exec tsc -b packages/core` passes (apps/server may not compile until Phase 3; see plan.md "Phase boundaries stay green")

## Phase 2: OpenAI adapter — empty reply, max_tokens finish (US4)

- [x] T007 Add failing tests in `packages/llm-openai/test/openai.test.ts`: null content resolves `""`; empty content resolves `""`; missing choices still raises `Invalid`; a stream ending with `max_tokens` reports `length`
- [x] T008 Implement per plan.md in `packages/llm-openai/src/adapter.ts`; tests pass

## Phase 3: Server — config, wiring, MCP (US1, US3)

- [ ] T009 Add failing tests: `IP_QA_JUDGE_MAX_TOKENS` default 256, accepts 64, rejects 8 and 5000 and "abc" (`apps/server/test/config.test.ts`); the stream's `verdict` event and the review API carry the reason (`apps/server/test/qa-api.test.ts`); the MCP Q&A tool returns `level3Reason` (`apps/server/test/mcp-qa.test.ts`)
- [ ] T010 Add `IP_QA_JUDGE_MAX_TOKENS` to `apps/server/src/config.ts` and pass it to `createQa`; add `level3Reason` in `apps/server/src/mcp/tools/qa.ts`; tests pass and `pnpm typecheck` passes for every package except `apps/web`
- [ ] T011 Document `IP_QA_JUDGE_MAX_TOKENS` in `docs/deploy.md`

## Phase 4: Web — the chip shows the reason (US3)

- [ ] T012 Add failing tests in `apps/web/test/`: the stream fold stores `reason` from a `verdict` event; `settleOpen` sets `interrupted`; a not-verified chip with a reason renders "Not verified: <text>" in its hover card; a reloaded turn shows the stored reason
- [ ] T013 Implement per plan.md in `apps/web/app/lib/{qa-stream,qa-review}.ts`, a reason-text map in `apps/web/app/lib/`, `apps/web/app/components/ds/citation-chip.tsx` and `apps/web/app/components/qa-conversation.tsx`; tests pass

## Phase 5: Spec 007 amendments and polish

- [ ] T014 Append the dated amendment notes from plan.md to `specs/007-cited-qa/research.md` (R7), `specs/007-cited-qa/data-model.md` (CitationEntry) `specs/007-cited-qa/contracts/qa-surfaces.md` (verdict event, CitationView) and `specs/007-cited-qa/contracts/llm-provider-port.md` (empty reply)
- [ ] T015 Run `pnpm check` and `bash scripts/check-denylist.sh`
- [ ] T016 E2E in light and dark against a fresh demo stack (orchestrator)
- [ ] T017 Real-gateway run; record supported, unsupported, not-verified counts and reasons on the card (orchestrator)

## Dependencies

- Phase 1 first: every later phase consumes the core types.
- Phase 2 is independent of Phase 1 and is grouped with it in one dispatch (recorded call: small, disjoint files).
- Phase 3, then Phase 4 and 5 (T014-T015) as one dispatch each; Phase 4 and 5 grouped (recorded call: the amendments are short prose).
- T016 and T017 are the orchestrator's, after implementation.
