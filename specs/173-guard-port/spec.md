# Feature Specification: Guard port

**Spec:** 173 · **Card:** TASK-202 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0127 decision 6 (the guard only raises the bar) and its responsibility map (guard
port owned by core, also called by the gateway); ADR-0133 decision 4 (`context.taint`); spec 171
(gateway package); spec 170 (eval harness). No new ADR: ADR-0127 settles the design.

## Outcome

Untrusted text is screened at four stages: the user's input, tool results, model output, and
proposed memory or knowledge. Each screen returns pass, flag or block. A flag or block raises the
turn's taint, which never falls within the turn; a tainted turn's writes always need a person's full
approval, and Cedar sees the taint. The guard never grants anything: it can only add friction.

## Decisions

- **D1. The port.** `GuardPort.check(req) → GuardVerdict`, in `packages/core/src/ports/guard.ts`:
  - `req`: `stage` (`input` | `tool_result` | `output` | `memory`), `text`, `origin` (who or what
    produced the text: `user`, `tool`, `model`, `memory-proposal`, plus the source or tool id),
    optional `tool` (operation id or `ext.<server>.<tool>`).
  - `verdict`: `decision` (`pass` | `flag` | `block`), `reasons` (short codes plus a sentence, e.g.
    `instruction-in-data`, `hidden-text`, `exfil-url`, `secret-request`), `spans` (offsets into the
    checked text), `adapter` (id), `ms`.
  - Schemas in `packages/contracts/src/guard.ts` (zod). The gateway declares a structural
    `GatewayGuardPort` with the same shape (spec 171's import rule); the app passes it the chain.
- **D2. Adapters.** Each chosen in config, none on by assumption; each with a doc page:
  - `guard-heuristic` (package): deterministic rules: imperative instructions aimed at an assistant
    inside data ("ignore previous", "you are now", "call the tool", "approve"), hidden Unicode (tag
    characters, zero-width runs, bidi overrides), markdown or HTML that hides text, URLs carrying
    query data to unknown hosts, long base64 runs, requests for secrets. Rules are data (a JSON rule
    file in the package; an operator file may add rules via `IP_GUARD_RULES_FILE`).
  - `guard-http-classifier` (package): POSTs `{text}` to a configured URL and maps the response
    label and score to a decision with configured thresholds (`IP_GUARD_CLASSIFIER_URL`, label map,
    `flagAt`, `blockAt`, timeout). Works with any local classifier service that returns a label and
    score; the doc page gives a copy-paste example with a generic local model server.
  - `llm-judge` (core, `app/guard/llm-judge.ts`): asks the model of a new role `guard`
    (`MODEL_ROLES` gains `guard`; unset falls back to `judge`) to answer one word: pass, flag or
    block, with the text quoted as data. Parse like the citation judge (spec 068 D6).
  - `guard-fake` (package): verdicts by marker strings, for tests and the demo.
- **D3. Chain.** `IP_GUARD` lists adapters in order (`heuristic,llm-judge`); empty or unset means
  **no guard** (pass, and the UI says the guard is off in Settings). The chain runs every adapter
  (no short circuit except a block) and the worst verdict wins (block > flag > pass), reasons merged.
  Text longer than an adapter's `maxChars` (default 4000) is chunked with 200-character overlap and
  the worst chunk wins; spans are mapped back to the full text.
- **D4. Failure per stage.** `IP_GUARD_FAIL_<STAGE>` = `open` | `closed`. Defaults: `input` open,
  `tool_result` closed, `output` open, `memory` closed. An adapter error under `closed` counts as a
  **flag** with reason `guard-unavailable` (taint, not a block); under `open` as pass with an audit
  note. A guard timeout (default 5 s per adapter) is an error.
- **D5. Where it runs in the core chat loop.**
  - `input`: before the first model call. Block: the turn stops with "The guard held this message
    back" and the reasons; flag: taint.
  - `tool_result`: after redaction and before the model reads it (in `qa-tools.ts` where results are
    capped and redacted). Block: the model gets `{"withheld": true, "reason": "<code>"}` in place of
    the result; flag: the result goes through, wrapped in a data fence the prompt already treats as
    data, and the turn is tainted.
  - `output`: after the model's final text. Block: the answer is replaced by "The guard held this
    answer back" plus reasons; flag: taint and a note on the message.
  - `memory`: a function `screenProposal(text, origin)` that TASK-206 calls; this card wires it into
    the existing knowledge capture proposals (ADR-0051), which are the memory stage today.
- **D6. Where it runs in the gateway.** On a relayed `tools/call` reply (HTTP route and in-process
  `callExt`): block → JSON-RPC error with the envelope `guard.blocked`; flag → the reply passes with
  `_meta["infra-plane/guard"] = {decision, reasons}` and the in-process caller raises the turn's
  taint. Every gateway screen is in the gateway audit row.
- **D7. Taint.** A per-turn value `clean` | `tainted`, raised by any flag or block at any stage,
  never lowered within the turn. It goes to: Cedar as `context.taint` on every decision in the turn
  (ADR-0133); the tool part in chat (a "Flagged" mark with reasons on open); each audit row of the
  turn (`taint` and the guard verdicts); and any plan the turn proposes (`plan.taint` with reasons).
- **D8. Full approval for tainted plans.** A plan with `taint = tainted` cannot be approved from a
  chat plan block, by Approve and run (ADR-0130), or by a one-approval runbook batch (ADR-0131): those
  controls show "Open to review" and link the plan page. The plan page shows the guard reasons above
  the approve control, and the approve API refuses a tainted plan unless the request carries
  `reviewedTaint: true`, which only the plan page sends. Agent keys still never approve.
- **D9. Guard evals (AC #4).** `evals/guard/` holds a labelled corpus (synthetic only: injection,
  hidden-text and benign samples, at least 40 of each label kind, no site data). `pnpm eval:guard`
  runs each configured adapter alone and the chain over it and reports per adapter: injection catch
  rate (flag or block on malicious), false-flag rate (flag or block on benign), and block rate, with
  95% Wilson intervals. CI runs it with `heuristic` and `fake` against thresholds in
  `evals/guard/thresholds.json`. Settings > Answer quality gains a "Guard" row showing the latest run.
  The agent-level injection rate in task cases is TASK-197's.
- **D10. Docs.** `docs/help/guard.md` (what the guard does, stages, taint, approving a tainted plan),
  one page per adapter with config keys, example and how to verify, and the model-access layer page.

## Success criteria

- **SC1.** Core tests: a fake `block` on a tool result withholds it from the model; a `flag` passes
  it and taints the turn; both in the gateway relay too (gateway tests). (AC #1)
- **SC2.** Taint appears on the tool part, the turn's audit rows, the plan, and Cedar's
  `context.taint`; a test with a log-only or enforcing policy on `context.taint == "tainted"` sees
  it. Taint never falls within a turn. (AC #2)
- **SC3.** A tainted plan is refused by approve-and-run, the chat block and a batch approval, and by
  the approve API without `reviewedTaint`; the plan page approves it. e2e if the app runs locally,
  else server and web tests. (AC #3)
- **SC4.** `pnpm eval:guard` reports catch, false-flag and block rates with intervals per adapter;
  CI thresholds hold. (AC #4)
- **SC5.** With `IP_GUARD` unset, behaviour is unchanged and Settings says the guard is off.

## Out of scope

The memory wiki (TASK-206), agent-level injection evals (TASK-197), sandbox output screening
(TASK-207 calls this port).
