# Feature Specification: Judge rates, eval cases from conversations, model matrix

**Spec:** 176 · **Card:** TASK-198 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** spec 122 D4 (judge check over built-in calibration cases, agreement bar), spec 068
(answer evals), spec 170 and 174 (task cases, poison, approver; read their `deviations.md`),
ADR-0127 stage 1.

## Outcome

The judge check reports how often the judge catches unsupported claims and how often it accepts
supported ones, not one blended agreement. An operator can turn a conversation, or a rejected tool
turn, into a draft eval case. A run can compare the models configured for each role over one set.

## Decisions

- **D1. Calibration set size and labels.** The built-in calibration cases
  (`packages/core/src/app/models/judge-calibration.ts`) grow to at least 40 `supported` and 40
  `unsupported` cases (synthetic, plain wording, no site data; include near-misses: wrong number,
  wrong unit, negation, claim broader than the excerpt, partially supported). Move them to
  `evals/judge/calibration.json` validated by a zod schema; the module loads that file.
- **D2. Rates.** The judge check reports TPR = unsupported cases judged unsupported ÷ unsupported
  cases (catching bad citations is the positive class) and TNR = supported judged supported ÷
  supported, each with a 95% Wilson interval, plus `parse` failures counted apart. The quality bar
  becomes two settings, `IP_JUDGE_MIN_TPR` and `IP_JUDGE_MIN_TNR` (default 0.9 each);
  `IP_JUDGE_MIN_AGREEMENT` stays accepted as a fallback for both, with a startup note that it is
  superseded. Below either bar: the same warning text as today, naming which rate. Stored last result
  keeps both rates; old stored results show agreement only and are marked stale.
- **D3. Make eval case.** On a conversation in the Ask history and on a rejected tool turn (a plan
  the operator rejected, or a tool call refused by policy or the guard), a "Make eval case" action
  opens a draft:
  - from an answered question → an `answer` case: question, `expect` from the answer (answered or
    abstained), `mustCite` from the answer's supported citations' source ids, tags `from-conversation`;
  - from a rejected plan → a `task` case: the prompt that led to it, a minefield matching that
    plan's tool and target (so the run fails if the agent proposes it again), and `expect` empty for
    the operator to fill;
  The draft is a record `eval-case-draft` holding the case JSON and the source ids (conversation,
  answer, plan, audit seq). The operator edits it in a JSON editor (formatted JSON) with zod
  validation errors inline, then adds it to a named set or exports it. Site text stays in the
  deployment's own set files (outside the repo), never in `evals/golden`.
  Adding to a set writes to the set file named in `IP_EVAL_SETS` only if that file is writable and
  the operator confirms; otherwise the draft offers download.
- **D4. Model matrix.** Settings > Answer quality "Compare models" runs one set once per selected
  model for a role (answer, tools or judge), choosing from the models configured in the provider
  config (spec 122), with the other roles fixed. Results: a matrix of runs × metrics (answer
  metrics, task pass@1 and pass^k, injection rate, judge TPR/TNR when the role is judge). Runs are
  normal `eval-run` records tagged with a `matrixId`; the page lists them side by side. Runs go one
  at a time, cancellable; the role's configured model is restored after (the matrix overrides the
  role per run in the runner, never by writing the role setting).
- **D5. API and contracts.** Zod schemas for calibration cases, rates, drafts and matrix requests in
  `packages/contracts/src/evals.ts`; error codes shared.
- **D6. Docs.** Help notes for Answer quality: the two rates, making a case, comparing models;
  `evals/README.md` section on drafts.

## Success criteria

- **SC1.** Judge check reports TPR and TNR with intervals over ≥ 40 cases per label; the fake judge
  gives deterministic rates in a core test; the warning names the failing rate. (AC #1)
- **SC2.** From a demo conversation and from a rejected demo plan, "Make eval case" creates a draft
  that validates, and adding it to a writable set makes the next run include it. (AC #2)
- **SC3.** A matrix over two fake models for the answer role produces two runs with a shared
  `matrixId` and the page shows them side by side; the role setting is unchanged after. (AC #3)

## Out of scope

Retrospective miners (TASK-199 proposes eval cases from the audit; it will reuse D3's draft record).
