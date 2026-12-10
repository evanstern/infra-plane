# Feature Specification: Level-3 judge — a usable token budget, a lenient parse, a stored not-verified reason

**Feature Branch**: `task-16-judge-budget-reason`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-16, finding F1 of the TASK-13 refactor triage
(`docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`), and operator
checkpoint OC-1 of `docs/design/qa-debt-sweep-2026-12-10-runbook.md` (decided 2026-12-10: default
budget 256, configurable; the reason shown in the chip's hover card).

The level-3 judge (spec 007, research R7) sends `max_tokens: 8` and accepts only an exact
one-word reply. A real-gateway replay on 2026-12-09 returned `""`, `""` and `"UNSUPPORT"`, all
with `finish_reason: "max_tokens"`, on prompts of about 2,200 tokens. About half the real chips
therefore end "not verified", and the record does not say why. The OpenAI adapter also raises
`Invalid` when a reply's `content` is `null`, which some gateways send when the budget runs out.
A replay on 2026-12-10 showed: at 8 tokens every reply was cut off; at 64 they completed but one
used 59; at 256 every reply was a full word, the largest using 75.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The judge can finish its reply (Priority: P1)

The operator asks a question against a real gateway. Citations settle as supported or
unsupported, not as not verified because the judge ran out of tokens.

**Independent Test**: with a fake LLM that records `maxTokens`, a judge call uses the configured
budget (default 256). With `IP_QA_JUDGE_MAX_TOKENS=64`, it uses 64.

**Acceptance Scenarios**:

1. **Given** no judge budget is configured, **When** the judge runs, **Then** each judge call
   requests `maxTokens: 256`.
2. **Given** `IP_QA_JUDGE_MAX_TOKENS=64`, **Then** each judge call requests 64.
3. **Given** `IP_QA_JUDGE_MAX_TOKENS` is outside 16 to 4096 or not a whole number, **Then** the
   server refuses to start and names the variable.

---

### User Story 2 - A verdict with trailing words still counts (Priority: P1)

The judge model writes `SUPPORTED.` or `UNSUPPORTED - the excerpt is about backups` or
`**Supported**, because …`. The leading word decides the verdict.

**Independent Test**: `parseJudgeVerdict` cases (see FR-003).

**Acceptance Scenarios**:

1. **Given** `"SUPPORTED because the excerpt says so"`, **Then** the verdict is supported.
2. **Given** `"unsupported."`, **Then** unsupported.
3. **Given** `"UNSUPPORT"`, `""`, `"Yes"` or `"supportedness"`, **Then** not verified, reason
   `parse`.

---

### User Story 3 - The record and the chip say why a citation is not verified (Priority: P1)

A citation ends not verified. The answer record stores the reason. The chip's hover card shows
"Not verified: <reason text>", live and after a reload, and MCP returns the reason too.

**Independent Test**: drive each producer in FR-005 with fakes; the stored citation carries the
listed reason, the `verdict` event carries it, the review view and MCP view carry it, and the
chip's hover card renders its text.

**Acceptance Scenarios**:

1. **Given** the judge reply does not parse, **Then** the stored reason is `parse`.
2. **Given** the judge call fails before the judge deadline, **Then** the citation settles at
   the deadline with reason `call-failed`. A call that throws at or after the deadline (it was
   aborted by the deadline) counts as `deadline`, not `call-failed`.
3. **Given** a judge call is still open at the deadline, **Then** reason `deadline`.
4. **Given** the cited chunk's text was not kept, **Then** reason `missing-chunk`.
5. **Given** the answer stops (`model-unavailable` or `failed`) with citations still checking,
   **Then** reason `stopped`.
6. **Given** the server restarts with an answer whose level 3 is `running`, **When** the startup
   recovery settles it, **Then** reason `interrupted`.
7. **Given** the web client's stream ends with chips still checking, **When** the client settles
   them locally, **Then** they show reason `interrupted`.
8. **Given** a citation that is supported, unsupported or still checking, **Then** its reason is
   `null`.

---

### User Story 4 - An empty or cut-off judge reply is not an adapter error (Priority: P1)

The gateway answers a judge call with `content: ""` or `content: null`. The adapter returns an
empty string, so the judge records `parse`, not a failed call. A stream that ends with
`finish_reason: "max_tokens"` is reported as cut off, like `"length"`.

**Acceptance Scenarios**:

1. **Given** a completion whose first choice has `message.content: null`, **Then** `complete`
   resolves `""`.
2. **Given** a completion with no `choices` array or no first choice, **Then** `complete` still
   raises `Invalid`.
3. **Given** a stream whose last finish reason is `"max_tokens"`, **Then** the stream's end has
   `stopReason: "length"`.

### Edge Cases

- Answer records written before this change have no `level3Reason`. Every read that builds a
  view treats a missing reason as `null`.
- A citation unsupported at release (level 2 failed) has reason `null`.
- The budget applies only to judge calls; answer calls are unchanged.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The judge token budget MUST be configurable by `IP_QA_JUDGE_MAX_TOKENS`, a whole
  number from 16 to 4096, default 256. The default lives in core as `JUDGE_MAX_TOKENS = 256`.
- **FR-002**: `createQa` and `judgeAnswer` MUST take the budget as an option, defaulting to
  `JUDGE_MAX_TOKENS`.
- **FR-003**: `parseJudgeVerdict` MUST accept a reply whose first word, after optional
  whitespace and the characters `"'\`*_`, is `SUPPORTED` or `UNSUPPORTED` in any case, followed by
  end of text or a non-letter character. Anything else is not verified with reason `parse`.
- **FR-004**: Core MUST define `LEVEL3_REASONS = ["parse", "call-failed", "deadline",
  "missing-chunk", "stopped", "interrupted"]` and `type Level3Reason`.
- **FR-005**: `CitationEntry` MUST gain `level3Reason: Level3Reason | null`, required in the type
  (non-optional), so every producer that builds a citation must set it. The schema defaults a
  missing value to `null`. Invariant: the reason is non-null only when `level3` is
  `not-verified`, and every new write of a `not-verified` citation sets a non-null reason
  (records written before this change may hold a `not-verified` citation with no reason).
  Producers:

  | Producer                                                       | Reason          |
  | -------------------------------------------------------------- | --------------- |
  | judge reply does not parse (`qa-judge.ts`)                     | `parse`         |
  | judge call fails; settled at the deadline (`qa-judge.ts`)      | `call-failed`   |
  | judge call still open at the deadline (`qa-judge.ts`)          | `deadline`      |
  | chunk text missing for the handle (`qa-judge.ts`)              | `missing-chunk` |
  | answer stopped before judging (`qa.ts`, `stopped`)             | `stopped`       |
  | startup recovery settles `running` (`qa-recover.ts`; TASK-17)  | `interrupted`   |
  | web client settles an interrupted stream (`qa-stream.ts`)      | `interrupted`   |

- **FR-006**: The `verdict` event MUST carry `reason: Level3Reason | null`. `CitationView` MUST
  carry `level3Reason: Level3Reason | null`, in the stream, the review API and the MCP tool
  result.
- **FR-007**: The citation chip's hover card MUST show "Not verified: <text>" for a not-verified
  citation with a reason, with this text per reason: `parse` "the checker's reply could not be
  read"; `call-failed` "the checker could not be reached"; `deadline` "the check did not finish
  in time"; `missing-chunk` "the source excerpt was not kept"; `stopped` "the answer stopped
  before it was checked"; `interrupted` "the check was interrupted".
- **FR-008**: The OpenAI adapter's `complete` MUST return `""` when the first choice's
  `message.content` is `null`, missing or `""`, and MUST still raise `Invalid` when there is no
  first choice. Its `stream` MUST map finish reason `"max_tokens"` to `stopReason: "length"`.
- **FR-009**: Spec 007 MUST be amended in this PR: research R7 (budget, lenient parse, reasons),
  data-model (`CitationEntry.level3Reason`), and contracts/qa-surfaces.md (`verdict` event and
  `CitationView`). Each amendment is a dated note; accepted text is not rewritten.
- **FR-010**: `docs/deploy.md` MUST document `IP_QA_JUDGE_MAX_TOKENS`. The `deploy/` env and
  compose examples are left alone in this task: `deploy/compose.yaml` belongs to TASK-14 (other
  sweep) and no example file lists Q&A variables today. Recheck once TASK-14 merges.
- **FR-011**: The web client's mirrored citation type MUST declare `level3Reason` as required
  (`Level3Reason | null`, not optional), so a web producer that omits it fails to compile.
- **FR-012**: The LLM port contract (`specs/007-cited-qa/contracts/llm-provider-port.md`) MUST
  gain a dated note: a reply whose content is `null` or missing is an empty reply (`""`), not a
  malformed response; `Invalid` stays for a response with no choice.

### Key Entities

- **CitationEntry** (answer record): gains `level3Reason`.
- **Level3Reason**: the closed set in FR-004.

## Success Criteria *(mandatory)*

- **SC-001**: A real-gateway run on the demo stack records judge counts (supported, unsupported,
  not verified, and not-verified reasons) on the card; `parse` no longer dominates.
- **SC-002**: `pnpm check` and the e2e suite (light and dark) pass.
- **SC-003**: Removing `level3Reason` from any producer in FR-005 (core and web) fails
  `pnpm typecheck`.

## Assumptions

- ADR-0010 is extended, not changed: level 3 still judges each citation with the same verdicts;
  the record gains a reason. No superseding ADR.
- A failed judge call keeps spec 007's behaviour of waiting for the deadline; only the reason is
  new.
- TASK-17 changes when startup recovery runs; this task only sets the reason at the existing
  recovery site so the code compiles and records honestly.
