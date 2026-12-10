---
id: TASK-13
title: 'Slice 2: Cited Q&A over knowledge sources'
status: Done
assignee: []
created_date: '2026-12-09T17:43:00Z'
updated_date: '2026-12-10T02:49:00Z'
labels:
  - slice
  - knowledge
dependencies:
  - TASK-7
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Second vertical slice (ADR-0004), next in the order the operator set under TASK-5 on 2026-12-09: A VM lifecycle, then B cited Q&A, then C backup proof.

An operator or agent asks a question in plain language. The answer is drawn from knowledge sources queried in place (ADR-0007) and from live state, and every claim cites its source (ADR-0010).

Builds:
- The LLM provider port (ADR-0006) and its baseline adapter, OpenAI-compatible Chat Completions.
- The context-source port (search, fetch), with a first adapter for a repository knowledge graph served over MCP (Akashic) and a live-state source built on the slice-1 hypervisor port.
- The query path: route, parallel fan-out with per-source deadlines, partial results naming timed-out sources, Reciprocal Rank Fusion, fetch the top results.
- App-owned citations: S-handles, inline [Sn] markers, validation levels 1 and 2 before display, level 3 in the background, chips showing supported, unsupported or checking, stale badges, and abstain when nothing supports an answer.
- A per-answer audit record of what was cited (ADR-0011), the Q&A screen in the UI, and an MCP tool for the same question path.

Out of scope: native provider citations. Operator decision, 2026-12-09: no native citations in this slice (ADR-0010 item 6 stays deferred). Writes to knowledge sources are also out of scope.

Use placeholders for every site-specific value (ADR-0002).

Spec: specs/007-cited-qa
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A Spec Kit spec exists under specs/ and is linked to this card
- [x] #2 Spec phase: Setup (Shared Infrastructure)
- [x] #3 Spec phase: Foundational (Blocking Prerequisites)
- [x] #4 Spec phase: User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP
- [x] #5 Spec phase: User Story 2 - Abstain instead of guessing (Priority: P1)
- [x] #6 Spec phase: User Story 3 - Know when a citation is stale (Priority: P2)
- [x] #7 Spec phase: User Story 4 - Review what was asked and cited (Priority: P3)
- [x] #8 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-09 claim: branch task-13-cited-qa. Worktree cut from origin/main and moved under the session worktree's .worktrees/ (harness write guard refuses the root's .worktrees/); deviation from the runbook path.
Spec draft: specs/007-cited-qa/spec.md. Three NEEDS CLARIFICATION items wait on the operator: FR-012 first source set, FR-013 live state as a source, FR-021 single-turn or conversation.
Advisor: phase=unscheduled-pre-spec served=claude-fable-5-2 outcome=adopted

2026-12-09 operator decision FR-012: Akashic is the only real document source in this slice; multi-source paths are tested with fake adapters. Open: FR-013, FR-021.

2026-12-09 operator decision FR-013: live hypervisor state is a source in this slice, built on the slice-1 hypervisor port; it wins over documents. Open: FR-021.

2026-12-09 operator decision FR-021: questions form conversations. Handles stay unique across a conversation; each turn re-supplies earlier cited chunks so ADR-0010 level 1 holds unchanged; one answer record per turn, grouped by conversation id (no new record type). No clarifications remain; next is the plan phase.

2026-12-09 plan phase: plan.md, research.md (Akashic MCP facts checked on code, doc and curated entries), data-model.md, contracts (LLM provider port, context-source port, Q&A surfaces), quickstart.md, ADR-0015 drafted as Proposed (supersedes ADR-0007 on acceptance).
Operator checkpoints before tasks: OC-0 accept ADR-0015; OC-1 citation states (not-verified, uncited marker; no amber); OC-2 real run before merge.
Spec amended by plan: a conversation counter record reserves turn and handle numbers.
Advisor: phase=unscheduled-plan-review served=claude-fable-5-2 outcome=adopted
Advisor review adopted except one item: the question text stays in qa.ask audit entries, because constitution principle III requires tool-call arguments in the audit log.

2026-12-09 OC-0: operator accepted ADR-0015; ADR-0007 marked Superseded by 0015.

spec-bridge sync: Setup (Shared Infrastructure): 0/3 · Foundational (Blocking Prerequisites): 0/16 · User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP: 0/18 · User Story 2 - Abstain instead of guessing (Priority: P1): 0/5 · User Story 3 - Know when a citation is stale (Priority: P2): 0/4 · User Story 4 - Review what was asked and cited (Priority: P3): 0/5 · Polish & Cross-Cutting Concerns: 0/8

T001-T003 (Setup) dispatched, commit 99c702e. pnpm check lint step fails only on Biome formatting of docs/adr/0015 and docs/adr/README.md (from the plan commit); folded into the Foundational dispatch.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

spec-bridge sync: Setup (Shared Infrastructure): 3/3 · Foundational (Blocking Prerequisites): 16/16 · User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP: 0/18 · User Story 2 - Abstain instead of guessing (Priority: P1): 0/5 · User Story 3 - Know when a citation is stale (Priority: P2): 0/4 · User Story 4 - Review what was asked and cited (Priority: P3): 0/5 · Polish & Cross-Cutting Concerns: 0/8

T004-T019 (Foundational) dispatched, commits aa760d2..4c16e47; pnpm check green (580 tests), denylist clean, verified by orchestrator.
Implementer choices reviewed and accepted: zod 4.6.7 added to packages/core for record schemas (a library, not a vendor SDK; boundary check allows it); IP_LLM_KIND optional, unset means the Q&A surface answers model-unavailable; level 2 passes when a quote is found in any cited chunk of the sentence.
Defect carried into Phase 3: the sentence splitter leaves a marker written after the terminator ('Claim. [S1] Next.') at the start of the next sentence, which misattributes the citation. Phase 3 attaches leading markers to the previous sentence. Context-source suite does not exercise the fetch deadline; Phase 3 adds that case.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 3 adapters (T025-T027, commits 50a2c6b..cd918a1): accepted. Fetch-deadline case added to the context-source suite. Choices accepted: boundary rule relaxed for source-hypervisor test/ only; hypervisor ids inventory, node/<name>, vm/<node>/<vmid>; links from publicUrl; akashic links use the /blob/<sha>/<path> layout (GitHub/Gitea only); llm-openai retries a connect failure once inside the deadline. Noted defects: test files are not type-checked by tsc -b; contract withDeadline folds rejections into timeout.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Advisor: phase=unscheduled-pre-implementation served=claude-fable-5-2 outcome=adopted
Phase 3 core and surfaces (T020-T024, T028-T034, commits ab43223..7ec9e8a): accepted after one correction. The implementer first marked a citation not-verified at once on a judge failure; spec edge case requires checking until the 45 s judge deadline; fixed in 7ec9e8a. The contract qa-surfaces.md now shows a level-2 failure as unsupported at release, per acceptance scenario 3. Splitter defect fixed (ab43223). Accepted choices: abstain reasons no-hits, sources-down, no-support, all-citations-failed, uncited; no-hits and sources-down make no model call even with carried chunks; the answer record is written once at stream end; audit names qa.ask and ask_question. Open: the qa-abstain test file (T038-T041) is Phase 4 work; shutdown does not wait for judges (the restart sweep covers it); SSE client abort untested.

OC-1 approved by the operator as proposed, 2026-12-09: Citation: not-verified (CircleHelp, unknown, pale); Marker: uncited (CircleDashed, unknown, mid); 'version unknown' and 'as indexed' are hover-card labels. Unblocks T035-T037, T042, T046, T051.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 3 UI (T035-T037, commits b7ed9f0..7dfef62): accepted. Orchestrator checked the demo stack with IP_LLM_KIND=fake: /ask streamed a turn, moved to /ask/<urn>, and showed the late retraction (the fake model's default reply is uncited). The /design not-verified chip and hover card render. The cited path in a browser waits on T052 (demo corpus). e2e/cited-qa.spec.ts is gated on IP_E2E_QA=1 and not run yet; run it after T052. Accepted choices: reload of /ask/:id shows a no-history notice until Phase 6 GET routes; the question box stays enabled and relies on the 409 turn_running message.

spec-bridge sync: Setup (Shared Infrastructure): 3/3 · Foundational (Blocking Prerequisites): 16/16 · User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP: 18/18 · User Story 2 - Abstain instead of guessing (Priority: P1): 0/5 · User Story 3 - Know when a citation is stale (Priority: P2): 0/4 · User Story 4 - Review what was asked and cited (Priority: P3): 0/5 · Polish & Cross-Cutting Concerns: 0/8

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 4 (T038-T042, commits 6d62b20..e093074): accepted. Audit found qa.ts and ask_question already complete; added qa-abstain and qa-partial tests and server tests. Page wording aligned with US2 scenarios 1 and 3; searched, timed-out and failed sources shown on separate lines. The GET-route part of T041 lands with Phase 6.

spec-bridge sync: Setup (Shared Infrastructure): 3/3 · Foundational (Blocking Prerequisites): 16/16 · User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP: 18/18 · User Story 2 - Abstain instead of guessing (Priority: P1): 5/5 · User Story 3 - Know when a citation is stale (Priority: P2): 0/4 · User Story 4 - Review what was asked and cited (Priority: P3): 0/5 · Polish & Cross-Cutting Concerns: 0/8

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 5 (T043-T046, commits f182ab9..a37a14c): accepted. Freshness is loaded lazily when a hover card opens, per ADR-0015; the stale badge with both versions and 'version unknown' show in the opened card, and the chip state itself does not change. US3 scenario wording ('the chip shows') read through ADR-0015; showing it on the closed chip would need eager checks and an ADR change. Contract qa-surfaces.md now documents the freshness response (state, versionBasis, unsupported and unreachable reasons).

spec-bridge sync: Setup (Shared Infrastructure): 3/3 · Foundational (Blocking Prerequisites): 16/16 · User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP: 18/18 · User Story 2 - Abstain instead of guessing (Priority: P1): 5/5 · User Story 3 - Know when a citation is stale (Priority: P2): 4/4 · User Story 4 - Review what was asked and cited (Priority: P3): 0/5 · Polish & Cross-Cutting Concerns: 0/8

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 6 (T047-T051, commits 8d29f01..06c387c): accepted after one correction. Freshness was owner-only, so an operator reviewing an agent's conversation got 403 on freshness; it now follows the review rule (operator reads any answer, an agent only its key's) through one shared assertMayRead, and the contract says so. US4 scenario 1 fields were present; tests added for failed sources and the scenario 2 'Open original' link. Accepted: list ordered by conversation createdAt, newest first (the store cannot sort by lastTurnAt); a past retracted turn shows 'No answer' and the reason without the sentence count; a turn streaming in another tab shows no live updates.

spec-bridge sync: Setup (Shared Infrastructure): 3/3 · Foundational (Blocking Prerequisites): 16/16 · User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP: 18/18 · User Story 2 - Abstain instead of guessing (Priority: P1): 5/5 · User Story 3 - Know when a citation is stale (Priority: P2): 4/4 · User Story 4 - Review what was asked and cited (Priority: P3): 5/5 · Polish & Cross-Cutting Concerns: 0/8

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 7 T052-T057 (commits 225e36c..70a5c7e): accepted. Demo stack answers out of the box (IP_LLM_KIND=fake scripted model, IP_FAKE_SOURCE=true docs corpus, control port 127.0.0.1:9501). Implementer ran pnpm e2e against the demo: 12 passed, e2e/qa.spec.ts in both themes; gallery badge count corrected to 37. Orchestrator walked the demo in the browser: cited answer with two supported chips (live and docs); after pnpm demo:qa bump-version runbook, reload loaded history and the hover card showed 'stale data: v1 then, v2 now' with 'as indexed'. Remaining: T058 (final checks recorded in the PR) and T059 (OC-2 real run).

T058 (orchestrator, 2026-12-09): pnpm check green (833 passed, 4 skipped); check-boundaries clean; check-denylist clean (11 patterns); pnpm e2e against the demo stack 12 passed, including e2e/qa.spec.ts light and dark. Draft PR opened; OC-2 (T059) gates the merge.

OC-2 run 1 (2026-12-09): real gateway (OpenAI-compatible, model cc/claude-opus-5-5, served claude-opus-5-5 per response) + real Akashic over MCP + fake hypervisor. Retrieval OK: both sources searched; the answer cited Akashic docs and live state with [Sn] markers. Wire-format surprise: the gateway ends a streamed reply WITHOUT the 'data: [DONE]' line; the last event carries finish_reason=stop plus usage, then the connection closes. llm-openai rejects a stream without [DONE] ('a stream that ended without [DONE]'), so the turn ended 'model unavailable' and every chip went not-verified. Non-streaming (judge) call is fine. Fix needed: treat a stream that closes after a choice with non-null finish_reason as complete. Config surprise: IP_LLM_URL must be the API base (/v1), not a dashboard URL.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

OC-2 run 2 (2026-12-09, after 4b8e34e): real gateway, answering+judge model cc/claude-opus-5-5 (gateway reports served=claude-opus-5-5); real Akashic over MCP; fake hypervisor. Step 3 PASS: sentences streamed, chips checking->final, live-state chips cite the hypervisor; answer flagged docs-vs-live disagreement. Step 4 PASS with note: hover card shows snippet, source (akashic: Service deployment), version (commit sha), 'as indexed' time; NO link because that repo's Akashic remote is SSH (git@...), and webBase() only links http(s) remotes (designed). Step 5 PASS: follow-up reused earlier handles S9/S10, new handles continued at S17. Step 9 PASS: Conversations lists all 3 conversations; reopened conversation shows both turns, final chip states (17 supported, 18 not-verified, 0 checking). Findings: (a) stream without [DONE] fixed in 4b8e34e; (b) follow-up answer ended mid-section, consistent with hitting ANSWER_MAX_TOKENS=1500 (finish_reason=length) with no notice to the reader; spec silent — operator decision pending; (c) not-verified rate ~50% on real data (level-3 judge on paraphrase and code excerpts) — observation for refactor triage; (d) markdown headings in answers render as 'uncited' sentences — observation; (e) IP_LLM_URL must be the API base (/v1).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

OC-2 run 3 (2026-12-09, after 32ae86d / T060, FR-033): same real gateway (served=claude-opus-5-5) and real Akashic. Old conversation (pre-cutOff records) reloads cleanly — schema default reads them as cutOff=false. The follow-up that was cut off at 1500 tokens now completes (2842 chars vs ~1900), ends on a full sentence, all chips final (0 checking), no cut-off notice (correct: stop reason was not length). The cut-off notice path itself is covered by tests (llm-openai, core, server SSE/MCP, web), not by a real-gateway run. OC-2 PASSED. T059 ticked.

spec-bridge sync: Setup (Shared Infrastructure): 3/3 · Foundational (Blocking Prerequisites): 16/16 · User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP: 18/18 · User Story 2 - Abstain instead of guessing (Priority: P1): 5/5 · User Story 3 - Know when a citation is stale (Priority: P2): 4/4 · User Story 4 - Review what was asked and cited (Priority: P3): 5/5 · Polish & Cross-Cutting Concerns: 9/9 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Setup (Shared Infrastructure): 3/3 · Foundational (Blocking Prerequisites): 16/16 · User Story 1 - Ask a question and get a cited answer (Priority: P1) 🎯 MVP: 18/18 · User Story 2 - Abstain instead of guessing (Priority: P1): 5/5 · User Story 3 - Know when a citation is stale (Priority: P2): 4/4 · User Story 4 - Review what was asked and cited (Priority: P3): 5/5 · Polish & Cross-Cutting Concerns: 9/9). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
