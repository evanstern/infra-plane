# Implementation Plan: Level 3 never stays running

**Branch**: `task-17-level3-settle` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/012-level3-settle/spec.md`

## Summary

Remove the start-up sweep's age gate and settle open citations of both swept answer kinds with
reason `interrupted`. Surface background-judge failures through a new `onJudgeError` hook,
logged by the server with the answer id and code only. In the web app, poll a loaded
conversation while any past turn is not final.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012); React (web)

**Primary Dependencies**: none new

**Storage**: the `answer` record; no shape change (spec 011 owns `level3Reason`)

**Testing**: vitest — `packages/core/test/{qa-restart,qa-answer}.test.ts`,
`apps/server/test/*` (wiring), `apps/web/test/qa-history.test.tsx` (fake timers); e2e by the
orchestrator

**Project Type**: monorepo: core, server, web

**Constraints**: no question, sentence, chunk or credential in logs (constitution I)

**Scale/Scope**: 5 source files, 3 to 4 test files, one spec-007 note

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. The log line holds an answer id and an error
  code only.
- **II. Ports and adapters**: PASS. No port changes; the hook is a core option.
- **III. Gate every write at the tool**: N/A. Recovery writes are system writes, already audited
  (`qa.recover`).
- **IV. Cite or abstain**: PASS. Strengthened: no chip claims "checking" forever.
- **V. Vertical slices, done in full**: PASS.
- **ADRs**: ADR-0010 unaffected (the verdicts and the deadline rule are unchanged; recovery's
  timing is a data-model rule).

Post-design re-check: PASS.

## Design

### Recovery (`packages/core/src/app/qa-recover.ts`)

- Drop the `clock() - createdAt < judgeMs` skip, the `judgeDeadlineMs` option and its import
  (keep the option accepted but unused only if a caller passes it; prefer removing it and its
  callers' argument).
- A shared helper `settleChecking(sentences)` maps `checking` citations to
  `{ level3: "not-verified", level3Reason: "interrupted" }`; both loops use it.
- Update the file header comment.

### Judge failure hook (`packages/core/src/app/qa.ts`)

Replace `.catch(() => answered)` on the background `judgeAnswer` with a catch that calls
`opts.onJudgeError?.({ answerId: answered.id, code: isPortError(e) ? e.code : "unknown" })`
inside a `try` (a throwing hook must not break anything) and then resolves `answered`.

Server (`apps/server/src/app.ts` or wherever `createQa` options are built): pass
`onJudgeError: ({ answerId, code }) => console.error(\`level-3 judge stopped: answer ${answerId}, ${code}\`)`.

### Web polling (`apps/web/app/lib/qa-session.ts`, `qa-review.ts`)

- `TurnState` (or the past-turn mapping in `turnFromAnswer`) keeps `level3` from `AnswerView`.
- `isFinal(a: AnswerView)` per FR-005, in `qa-review.ts`.
- In `loadHistory`, after applying a fetched conversation: if any fetched turn is not final and
  the conversation is still being watched, schedule one `setTimeout(3000)` that calls
  `loadHistory` again; count attempts per conversation; stop at 40.
- Export `stopHistory(conversationId)` that clears the timer and the count; call it from the
  `useEffect` cleanup next to the existing `loadHistory` call in
  `apps/web/app/components/qa-conversation.tsx` (line ~198).
- Polled refreshes do not set the history status back to "loading" (no spinner flicker).

### Spec 007 amendment

Append after the "Start-up sweep" paragraph in `specs/007-cited-qa/data-model.md`:
`> **Amended 2026-12-10 by spec 012 (TASK-17):** the sweep settles every running level 3 regardless of age, and settles the checking citations of streaming answers it fails; open citations become not-verified with reason interrupted (spec 011).`

## Project Structure

```text
packages/core/src/app/{qa-recover,qa}.ts
apps/server/src/{index,app}.ts (recoverQa call, onJudgeError wiring)
apps/web/app/lib/{qa-session,qa-review}.ts
apps/web/app/components/qa-conversation.tsx (effect cleanup)
specs/007-cited-qa/data-model.md (amendment note)
```

## Complexity Tracking

None.
