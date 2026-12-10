# Refactor triage — TASK-13 (cited Q&A), 2026-12-10

- **Run id:** gifted-chatelet-d35479-2026-12-10-03-06-34
- **Mode:** range, `84af032..b26bd55` (PR #12, TASK-13). 68 commits, 148 files.
- **Evaluation report:** [team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md](team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md). The team-review engine ran with a lead, 2 seniors and 2 scouts; its output gate passed.
- **Intent record:** `specs/007-cited-qa/` and ADR-0010, 0011, 0015.
  - No sweep runbook covers TASK-13. `docs/design/board-sweep-2026-12-09-runbook.md` scopes other tasks; a grep finds no TASK-13.
  - The repo has no `docs/wiki/`.
  - The intent-drift pass ran against the spec and the ADRs only.
- **Disposition method:** an operator walk; each finding was put to the operator as its own question.
- **Prior art:** this is the first triage record in `docs/reviews/`. F21 and F24 were accepted as by-design during TASK-13 (card notes), and are carried forward as prior art.

last-run-at: b26bd5585696bece7356162f22d164a6d9cac956

## Advisor consults

Advisor: phase=unscheduled-pre-triage served=claude-fable-5-2 outcome=adopted
Advisor: phase=unscheduled-review-senior-core served=claude-fable-5-2 outcome=adopted

The repo has no `advisor` key, so the `triage-pre-triage` checkpoint was formally a no-op. Both consults are logged as unscheduled.

- **The lead's consult:**
  - It asked for F1's cause to be proved by a real judge replay.
  - It added F29, which was dropped from the candidate list.
  - It asked for F3 and F15 to be verified.
  - It regraded F5, and marked F21 and F24 as prior art.
- **Senior A's consult** (served model read from its transcript): it asked for precise attribution of the not-verified causes.

## Corrections to the proven report

These are recorded here, so the gate-proven report is not rewritten.

- **F1 cause, now evidenced.** The lead replayed 5 judge calls against the real gateway on 2026-12-09, with `max_tokens` 8.
  - The replies were `"SUPPORTED\n\n"` twice, `""` twice and `"UNSUPPORT"` once. Every reply had `finish_reason: "max_tokens"`, a non-standard value, and about 2,200 prompt tokens, because the gateway injects a system prompt.
  - The cause is the token budget, not judge quality, and not call failures: failed calls hold a chip for 45 s, but OC-2 chips settled in 20–30 s.
  - So native provider citations are **not** yet triggered by poor level-3 quality. Re-measure after TASK-16.
- **F3 and F15** were verified by the lead (`apps/web/app/lib/qa-review.ts:79`; portal at `apps/web/app/components/ds/citation-chip.tsx:113`). The report's path `apps/web/app/components/citation-chip.tsx` should read `apps/web/app/components/ds/citation-chip.tsx`.
- **F4:** the src-only tsconfig pattern predates the range. The two hidden test type errors are the in-range evidence.
- **F5:** regraded to medium. `list_repos` returned no userinfo URLs on 2026-12-09.
- **F2:** the 45 s skip is specified in `data-model.md` and pinned by `packages/core/test/qa-restart.test.ts:84`, so the fix carries a spec amendment.
- **The OC-1 refutation** should cite `specs/007-cited-qa/plan.md:102`, not `:1`.
- **F29 is added:** a mid-stream SSE client abort is untested (`apps/server/src/api/qa.ts:82`). Only `apps/server/test/inventory.test.ts` exercises aborts.
- **Bundles split:** F22 into F22a, F22b and F22c; F26 into F26a–F26e.

## Dispositions

| Finding                                                        | Verdict | Rationale                                                                                         | Card    |
| -------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------- | ------- |
| F1 judge token budget, strict parse, no reason stored          | accept  | Proven by replay; it is the main trust-signal defect                                              | TASK-16 |
| F2 level 3 stuck `running` (server)                            | accept  | A spec hole plus a swallowed failure; needs a data-model amendment                                | TASK-17 |
| F3 reloaded in-flight turn never refreshes (UI)                | accept  | Same defect seen from the UI                                                                      | TASK-17 |
| F4 test files not type-checked                                 | accept  | Two real errors already hide there                                                                | TASK-18 |
| F5 clone-URL credentials into citation links                   | accept  | A real leak path, though none exists today; small fix                                             | TASK-19 |
| F6 no SSE heartbeat on Q&A stream                              | accept  | Breaks behind a proxy; the inventory pattern exists                                               | TASK-20 |
| F7 shutdown ignores level-3 judges                             | accept  | Verdicts are lost and close is delayed; `qa.idle()` exists                                        | TASK-20 |
| F29 client abort mid-stream untested                           | accept  | The "turn runs to its end" promise is unproven                                                    | TASK-20 |
| F8 LLM port contract and suite trail the code                  | accept  | The next adapter could silently break FR-033                                                      | TASK-21 |
| F9 context-source `withDeadline` treats rejection as timeout   | accept  | The slow-source tests prove nothing                                                               | TASK-21 |
| F10 markdown flagged uncited, raw `**` shown                   | accept  | Weakens the uncited trust signal (FR-024)                                                         | TASK-22 |
| F11 no citation span; level 2 per sentence                     | defer   | Design work. Revisit in the slice that needs action-grade proof; known drift from ADR-0010 and R6 | —       |
| F12 generator not closed on throw                              | accept  | Leaks the HTTP stream until the deadline                                                          | TASK-23 |
| F13 answer schema version decorative                           | accept  | FR-029 drift; a workaround already in code                                                        | TASK-23 |
| F14 budget overflow silent; live chunk droppable               | accept  | FR-013 "live state wins" is unenforced and untested                                               | TASK-24 |
| F15 hover link not keyboard-reachable; whole answer aria-live  | accept  | Accessibility gaps on the main surface                                                            | TASK-25 |
| F16 `ask()` hangs without a turn event                         | accept  | A real hang path                                                                                  | TASK-25 |
| F17 misconfiguration looks like an outage; `/v1` not validated | accept  | OC-2 hit exactly this                                                                             | TASK-26 |
| F18 slow `list_repos` sinks every Akashic fetch                | accept  | A link nicety can take down the source                                                            | TASK-19 |
| F19 MCP citations built separately from `citationView`         | accept  | FR-031 parity risk                                                                                | TASK-27 |
| F20 no MCP freshness tool for agents                           | accept  | The contract promises it; the core path is dead                                                   | TASK-27 |
| F21 SSH remotes give no citation link                          | defer   | Prior art: by design in TASK-13. Revisit with an opt-in link-base setting                         | —       |
| F22a Q&A wiring falls back to fakes                            | accept  | A production wiring slip would serve fakes                                                        | TASK-26 |
| F22b demo fakes not refused in production                      | accept  | Matches the OIDC precedent                                                                        | TASK-26 |
| F22c fake control port unauthenticated                         | reject  | Demo only; bound to 127.0.0.1 in compose and covered by F22b                                      | —       |
| F23 judge retry overwrites the whole record; mixed clocks      | accept  | Latent clobber; the comment is wrong                                                              | TASK-23 |
| F24 mid-stream crash erases shown text                         | reject  | Prior art: the write-once record is by design (TASK-13); the audit entry keeps the question       | —       |
| F25 arbitrary values and inline colours                        | accept  | Design-token drift                                                                                | TASK-25 |
| F26a Biome `useOptionalChain` warnings                         | accept  | A nit riding on a related card                                                                    | TASK-23 |
| F26b paging written three times                                | accept  | A nit riding on a related card                                                                    | TASK-23 |
| F26c carried chunks re-added under new handles                 | accept  | A nit riding on the retrieval card                                                                | TASK-24 |
| F26d `useFreshness` per sentence                               | accept  | A nit riding on the web card                                                                      | TASK-25 |
| F26e `qa.ask` audited as succeeded on accept                   | accept  | A doc-only fix riding on the config card                                                          | TASK-26 |
| F27 `IP_TEST_*` gates and `IP_FAKE_SOURCE*` docs gaps          | accept  | Docs riding on the config card                                                                    | TASK-26 |
| F28 token usage not recorded                                   | defer   | Pick up when a slice needs cost tracking                                                          | —       |

Totals: 35 findings. 30 accepted onto 12 cards (TASK-16 to TASK-27). 3 deferred (F11, F21, F28). 2 rejected (F22c, F24).

## Cards and dependencies

All cards carry the labels `debt` and `cited-qa`.

- **TASK-16, judge:** no dependencies.
- **TASK-17, level 3 stuck:** no dependencies.
- **TASK-18, type-check tests:** no dependencies. Land it early, because it may surface errors in files the other cards touch.
- **TASK-19, Akashic hardening:** no dependencies.
- **TASK-20, stream lifecycle:** no dependencies.
- **TASK-21, contracts:** depends on TASK-16, for the finish-reason mapping.
- **TASK-22, markdown:** no dependencies.
- **TASK-23, core robustness:** depends on TASK-16 and TASK-17, which share `qa-judge.ts` and `qa-recover.ts`.
- **TASK-24, retrieval budget:** depends on TASK-23, which shares `qa.ts`.
- **TASK-25, web fixes:** depends on TASK-17, which shares the reload path.
- **TASK-26, config hardening:** depends on TASK-16, which shares `adapter.ts`.
- **TASK-27, MCP parity:** no dependencies.
