# Implementation Plan: The LLM and context-source contracts catch up with the code

**Branch**: `task-21-contract-catch-up` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/015-contract-catch-up/spec.md`

## Summary

Document the LLM port as it is, make both contract suites enforce the real rules, and keep
`cutOff` on abstention paths. Mostly tests and documents; one small change in `qa.ts`.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012)

**Primary Dependencies**: none new

**Storage**: unchanged (`cutOff` already exists)

**Testing**: vitest — the shared suites in `packages/core/test/contract/` run by
`packages/{llm-fake,llm-openai,source-fake,source-hypervisor,source-akashic}/test/contract.test.ts`;
`packages/core/test/qa-abstain.test.ts` (or `qa-answer`) for cutOff

**Project Type**: monorepo; core tests and adapter test harnesses

**Constraints**: accepted spec text is amended by dated notes only

**Scale/Scope**: 2 shared suites, 5 adapter harnesses, `qa.ts` abstain paths, 3 spec-007 notes

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. Fixtures stay synthetic.
- **II. Ports and adapters**: PASS. Strengthened: the contracts now describe and test the ports
  as built, so a new adapter is held to them.
- **III. Gate every write at the tool**: N/A.
- **IV. Cite or abstain**: PASS. A cut-off abstention is reported honestly.
- **V. Vertical slices, done in full**: PASS.
- **ADR-0006 / ADR-0010**: unaffected.

Post-design re-check: PASS.

## Design

### LLM suite

- `requests.lengthCut: CompletionRequest` (stream ends with a length finish) and
  `requests.finishedWithoutDone: CompletionRequest` (stream sends a normal finish reason, then
  closes without the end signal), each with expected deltas/text where useful.
- A helper drains a generator and returns `{ deltas, end }` by looping `next()` until `done`.
- New tests: normal → `end.stopReason === "stop"`; lengthCut → `"length"`;
  finishedWithoutDone → ends normally with the expected text.
- `llm-openai` harness: SSE fixtures with `finish_reason: "length"` and a stream ending after a
  `finish_reason: "stop"` chunk with no `[DONE]` (its stub already serves recorded fixtures).
- `llm-fake` harness: script a length stop and a normal finish; for the fake, "without the end
  signal" is equivalent to a normal end — the harness supplies a request that ends normally.

### Source suite

`withDeadline` resolves `"timeout"` on the timer and `"rejected"` (or rethrows) on rejection; the
slow tests assert `toBe("timeout")`. Run all three source adapters; fix a harness whose slow mode
rejects (the suite's own comment says slow mode must stall).

### cutOff (`packages/core/src/app/qa.ts`)

`cutOff` is known after the stream loop. Pass it into `abstain(...)` (for the paths after the
loop: early `no-support` on an empty answer, late `no-support`, `uncited`, `all-citations-failed`)
so `finalize` and the `done` event record it. `stopped(...)` keeps `false`. Add a test: a scripted
length stop whose sentences have no passing citation → late abstention with `cutOff: true` on the
record and the `done` event.

### Documents

Dated notes `> **Amended 2026-12-10 by spec 015 (TASK-21):** …`:
- `contracts/llm-provider-port.md`: after the interface block (the generator signature,
  `LlmStreamEnd`, mapping `stop`/absent → `stop`, `length`/`max_tokens` → `length`, other →
  `other`) and after Rules (end-of-stream rule); after "Contract suite" (the new assertions).
- `research.md` R1: the end-of-stream rule and `stopReason`.
- `data-model.md`: `cutOff` is recorded on abstention paths; a failed stream leaves it false.

## Project Structure

```text
packages/core/test/contract/{llm-provider,context-source}.contract.ts
packages/{llm-fake,llm-openai,source-fake,source-hypervisor,source-akashic}/test/contract.test.ts (+ fixtures)
packages/core/src/app/qa.ts (abstain cutOff)
packages/core/test/qa-abstain.test.ts
specs/007-cited-qa/{research,data-model}.md, contracts/llm-provider-port.md
```

## Complexity Tracking

None.
