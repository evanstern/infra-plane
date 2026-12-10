# infra-plane — team review (range 84af032..b26bd55, TASK-13 cited Q&A)

**Lens:** drift and tech debt since 84af032..b26bd55 (TASK-13, slice 2 cited Q&A, PR #12): clobbered design decisions, slap-dash fixes, spec 007 requirements dropped, ADR-0010/0011/0015 contradicted. Invoked by `pdlc:refactor-triage` in range mode.

**Team:** lead plus two seniors (core engine; adapters and server) and two scouts (web UI and e2e; tests, lint and docs). Read-only. The lead spot-checked every high claim; refutations are noted inline.

**Intent record:** `specs/007-cited-qa/` (spec, plan, research, contracts, tasks) and ADR-0010, 0011, 0015. Missing: no sweep runbook covers TASK-13, and the repo has no `docs/wiki/`. The drift pass is therefore against the spec and the ADRs only.

**TL;DR:** The slice is well built where it matters most:

- a careful streaming sentence splitter;
- pure level-1 and level-2 checks;
- an atomic turn claim;
- one shared visibility rule;
- thin, contract-tested adapters.

The one thing to worry about is that **the trust signals are noisy**:

- "Not verified" mostly means "the judge reply failed to parse, or the call failed", not "unverified". The record does not keep the cause, so the roughly 50% not-verified rate from OC-2 cannot be diagnosed (F1).
- "Uncited" fires on markdown headings (F10).
- A citation can stick at "checking" (F2, F3).

Second worry: **tests are not type-checked**, and at least two real type errors already hide there (F4). There is also a credential-leak path in Akashic citation links (F5).

## What we like

- **Streaming splitter.** It holds a sentence until no trailing marker can arrive, and is property-tested for any chunking. See `packages/core/src/domain/sentences.ts:45`.
- **Atomic turn claim.** Each turn is claimed by compare-and-set on a conversation counter record (`packages/core/src/app/qa.ts:188`). `finalize` frees the conversation on every exit (`packages/core/src/app/qa.ts:310`).
- **Pure level-1 and level-2 checks.** They are domain functions with tight tests (`packages/core/src/domain/citation-checks.ts:56`).
- **One visibility rule.** `assertMayRead` is shared by review and freshness (`packages/core/src/app/qa.ts:64`).
- **Thin adapters.** They run shared contract suites (`packages/llm-openai/test/contract.test.ts:8`, `packages/source-akashic/test/contract.test.ts:5`). A hand-rolled SSE parser covers CR, CRLF and split code points (`packages/llm-openai/src/sse.ts:10`).
- **Deadline aborts distinguished.** `startDeadline().expired()` separates a deadline abort from other aborts, with at most one connect retry (`packages/llm-openai/src/adapter.ts:41`).
- **Credentials contained.** Credentials are never logged, and non-2xx bodies are discarded (`packages/llm-openai/src/adapter.ts:86`).
- **Robust UI stream handling.** The SSE reducer is pure and tested. A stream without `done` settles open chips (`apps/web/app/lib/qa-stream.ts:133`).

## What could be improved

Findings are numbered for triage, most important first.

1. **F1 (high, debt): "not verified" is mostly call or parse failure, and the cause is not kept.**
   - The judge reply must match an anchored one-word regex (`packages/core/src/app/qa-prompts.ts:69`), within an 8-token budget (`packages/core/src/app/qa-judge.ts:15`).
   - A chatty reply, or a reasoning model that spends its budget before writing, gives not-verified. An empty reply throws Invalid in the adapter (`packages/llm-openai/src/adapter.ts:183`).
   - No `level3Reason` is stored (`packages/core/src/domain/answer.ts:80`).
   - The adapter always sends `max_tokens`, which OpenAI reasoning models reject (`packages/llm-openai/src/adapter.ts:73`).
   - Per the deferral record, poor level-3 quality is the trigger to revisit native provider citations.
2. **F2 (high, spec SC-003): level 3 can stay `running` on the server.**
   - A store failure in the judge is swallowed with no log (`packages/core/src/app/qa.ts:592`).
   - The start-up sweep skips answers younger than 45 s, though nothing in a fresh process is judging them (`packages/core/src/app/qa-recover.ts:89`).
3. **F3 (high, UI): a reloaded in-flight turn never refreshes.**
   - Stored `pending` or `running` answers render as streaming or checking forever (`apps/web/app/lib/qa-review.ts:59`). Nothing polls.
4. **F4 (high, debt): test files are never type-checked.**
   - Every package `tsconfig` includes only `src` (`packages/core/tsconfig.json:7`).
   - `pnpm check` skips the web `typecheck` script (`package.json:22`, `apps/web/package.json:9`).
   - The lead confirmed two real errors: `apps/web/test/citation-freshness.test.tsx:59` (TS2493) and `packages/source-akashic/test/akashic.test.ts:153` (TS2379).
5. **F5 (high-med, bug): clone-URL credentials can leak into citations.**
   - `webBase` keeps `https://user:token@host/...` (`packages/source-akashic/src/index.ts:61`). The result becomes `ref.url`, which is stored and served (`packages/source-akashic/src/index.ts:191`).
6. **F6 (med, drift from the existing pattern): the Q&A SSE stream has no heartbeat.**
   - Inventory sends one every 15 s (`apps/server/src/api/inventory.ts:102`). `POST /api/qa/turns` sends none (`apps/server/src/api/qa.ts:66`).
   - A proxy with a 60 s idle timeout can cut a turn while it waits for sources, the model or the judge.
7. **F7 (med, lifecycle): shutdown does not wait for level-3 judges.**
   - Shutdown waits on `gate.idle()` only (`apps/server/src/index.ts:123`); `qa.idle()` is never called (`packages/core/src/app/qa.ts:622`).
   - UI turns hold `server.close()` for up to about 165 s.
8. **F8 (med, spec drift): the LLM port contract trails the code.**
   - `contracts/llm-provider-port.md` still says `AsyncIterable<string>`, and says that a stream without `[DONE]` is Invalid (`specs/007-cited-qa/contracts/llm-provider-port.md:32`).
   - The contract suite checks neither `stopReason` nor the finish-without-`[DONE]` case (`packages/core/test/contract/llm-provider.contract.ts:1`).
   - `cutOff` is recorded only on the answered path (`packages/core/src/app/qa.ts:576`).
9. **F9 (med, test debt): the context-source contract `withDeadline` maps any rejection to "timeout".**
   - See `packages/core/test/contract/context-source.contract.ts:25`. An adapter that throws at once passes the "slow source is abandoned" cases.
10. **F10 (med, drift from FR-024): markdown is treated as text.**
    - Heading-only and bold lines become "uncited" sentences (`packages/core/src/domain/citation-checks.ts:74`).
    - The UI renders raw `**` (`apps/web/app/components/qa-conversation.tsx:80`).
    - The "plain sentences" prompt rule is not enforced (`packages/core/src/app/qa-prompts.ts:16`).
11. **F11 (med, drift from ADR-0010 and research R6): citations carry no span, and level 2 is checked per sentence.**
    - A citation entry has no span (`packages/core/src/domain/answer.ts:80`), and level 2 is applied to every citation in the sentence (`packages/core/src/domain/citation-checks.ts:80`).
    - A sentence citing [S1][S2] for two facts is judged as a whole against each handle.
12. **F12 (med, debt): the manual generator loop leaks the HTTP stream on throw.**
    - `chunks.return()` runs only on the noSupport path (`packages/core/src/app/qa.ts:540`). The mid-stream return is untested.
13. **F13 (med, drift from FR-029): the answer schema version is decorative.**
    - `answerRecordSchema` is never parsed at runtime. `cutOff` was added at version 1 (`packages/core/src/domain/answer.ts:7`). Hence the workaround at `packages/core/src/app/qa-review.ts:137`.
14. **F14 (med, drift from FR-013): retrieval budget overflow is silent.**
    - `alloc.skipped` is discarded (`packages/core/src/app/qa.ts:431`), so a low-ranked live chunk can be dropped without trace.
    - "Live state wins" exists only in the prompt (`packages/core/src/app/qa-prompts.ts:13`) and is untested.
15. **F15 (med, a11y): two accessibility gaps.**
    - The hover-card "Open original" link cannot be reached by keyboard; the Radix hover card closes on blur (`apps/web/app/components/citation-chip.tsx:113`).
    - The whole answer is an `aria-live` region, so every verdict re-announces it (`apps/web/app/components/qa-conversation.tsx:144`).
16. **F16 (med, bug): `ask()` hangs if the stream ends before a `turn` event.**
    - See `apps/web/app/lib/qa-session.ts:57`. The button stays on "Asking…".
17. **F17 (med, gap): misconfiguration looks like an outage.**
    - LLM 401 and 403 become Unreachable (`packages/llm-openai/src/adapter.ts:88`), and there is no readiness probe.
    - `IP_LLM_URL` is not checked for the API base, and docs give `/v1` only as an example (`apps/server/src/config.ts:236`, `docs/deploy.md:51`). OC-2 hit exactly this.
18. **F18 (med): one slow `list_repos` call stalls every Akashic fetch.**
    - It runs inside the fetch deadline and its failure is not cached (`packages/source-akashic/src/index.ts:157`).
19. **F19 (med, FR-031 parity risk): MCP citations are built separately.**
    - `ask_question` builds them inline with `.slice(0, 300)` (`apps/server/src/mcp/tools/qa.ts:55`) instead of the shared `citationView` (`packages/core/src/app/qa.ts:167`).
20. **F20 (med, contract drift): no MCP freshness tool for agents.**
    - The contract promises agents freshness of their own answers (`specs/007-cited-qa/contracts/qa-surfaces.md:110`). No tool exposes it, so the agent branch is dead code.
21. **F21 (low-med): SSH remotes give no citation link.**
    - By design (`packages/source-akashic/src/index.ts:60`). Any rewrite should be an opt-in mapping, and GitLab needs `/-/blob/`.
22. **F22 (low): fakes can slip into production.**
    - Missing factories fall back to fakes (`apps/server/src/qa-wiring.ts:70`).
    - `IP_LLM_KIND=fake` and `IP_FAKE_SOURCE` are not refused when `NODE_ENV=production` (`apps/server/src/config.ts:208` sets the precedent).
    - The fake-source control port has no authentication (`packages/source-fake/src/control.ts:48`).
23. **F23 (low): judge `write()` retry overwrites the whole record.**
    - The comment says it reapplies owned fields; it actually writes the whole record (`packages/core/src/app/qa-judge.ts:51`). It mixes real time with the injected clock (`packages/core/src/app/qa-judge.ts:141`).
24. **F24 (low, by design): a mid-stream crash erases what was shown.**
    - Recovery leaves `failed` with no sentences (`packages/core/src/app/qa-recover.ts:55`). The record is written once at stream end, by design.
25. **F25 (low): web token drift.**
    - Arbitrary values `h-[18px]`, `max-w-[66ch]`, `leading-[1.7]` and inline colours (`apps/web/app/components/citation-chip.tsx:102`).
    - A scout's claim that `text-md` is not a token was refuted: it is at `apps/web/app/styles/tokens.css:334`.
26. **F26 (low): small cleanups.**
    - Biome `useOptionalChain` at `packages/core/src/app/qa-recover.ts:54` and `:93`.
    - Paging written three times (`packages/core/src/app/qa-review.ts:163`).
    - Carried chunks not deduplicated (`packages/core/src/app/qa.ts:431`).
    - `useFreshness` runs per sentence (`apps/web/app/components/qa-conversation.tsx:77`).
    - `qa.ask` is audited as succeeded on accept (`apps/server/src/api/qa.ts:66`).
27. **F27 (low): docs gaps.**
    - The `IP_TEST_*` opt-in gates are documented only in research (`specs/007-cited-qa/research.md:231`).
    - `IP_FAKE_SOURCE*` is missing from the R12 table.
28. **F28 (low, future): token usage is never recorded.**
    - The adapter skips usage chunks (`packages/llm-openai/src/adapter.ts:138`); later slices need it for cost tracking.

Refuted: a scout claimed the `not-verified` state needs design-system approval. The operator approved it at OC-1 (`specs/007-cited-qa/plan.md:1`).

## What should be removed

- **Fake fallbacks in Q&A wiring.** Make the factories required now that `realQaFactories` exists (`apps/server/src/qa-wiring.ts:70`).
- **Unused `deadlineMs`.** It is a parameter on `sourceAkashic` that nothing uses (`apps/server/src/qa-wiring.ts:26`).
- **Redundant boundary regex** (`scripts/check-boundaries.mjs:18`).
- **Inline MCP citation mapping.** Use `citationView` instead (`apps/server/src/mcp/tools/qa.ts:55`).
- **The answer closure in `qa.ts`.** It runs 627 lines; pull the answer assembler out as a pure function over `(deltas, stopReason)` (`packages/core/src/app/qa.ts:479`).

## Stealing for later

- **Hold-until-sure streaming splitter, with any-chunking property tests** (`packages/core/src/domain/sentences.ts:57`). Portable to any streamed-text post-processing.
- **Counter record as a compare-and-set claim** (`packages/core/src/app/qa.ts:208`). Portable to any "next N" allocation over a versioned record store.
- **`startDeadline` with `expired()`** (`packages/llm-openai/src/adapter.ts:41`). Portable to every adapter that must tell a deadline from a cancel.
- **Racing `connect` against an abort promise for SDKs with no signal** (`packages/source-akashic/src/index.ts:110`).

## New ideas — toward a trustworthy cited-answer engine

1. **Store the reason for not-verified.** Store `level3Reason` (parse, call-failed, deadline, missing-chunk). Then loosen the judge parse to a leading word and raise the budget. This reuses `parseJudgeVerdict` and `judgeAnswer`.
2. **Close out every non-final level 3.** Make the start-up sweep settle all `running` answers. Have the UI poll an answer's state while it shows `checking`. This reuses `recoverQa` and the existing freshness fetch pattern.
3. **Type-check tests in `pnpm check`.** Add `tsconfig.test.json` per package, or one root test project, plus the web `typecheck`. Fix the two known errors.
4. **Bring the LLM contract up to date.** Update `llm-provider-port.md` and the contract suite to cover `stopReason` and finish-without-`[DONE]`.
5. **Handle markdown before the checks.** Strip or render it, and skip heading-only lines in the uncited check.

## Questions for you

- **F11, citation spans.** Do you want claim-level spans now, or deferred to the slice that needs action-grade proof?
- **F1, native citations.** Level-3 quality is the stated trigger to revisit native provider citations. Revisit now, or fix the judge first?
