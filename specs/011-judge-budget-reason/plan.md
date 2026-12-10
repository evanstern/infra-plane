# Implementation Plan: Level-3 judge — budget, lenient parse, stored not-verified reason

**Branch**: `task-16-judge-budget-reason` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/011-judge-budget-reason/spec.md`

## Summary

Core gains a `Level3Reason` type and a required `level3Reason` on `CitationEntry`, set by every
producer of a not-verified verdict. The judge's token budget becomes an option (default 256) wired
from `IP_QA_JUDGE_MAX_TOKENS`. `parseJudgeVerdict` reads the leading word. The OpenAI adapter
returns `""` for a null reply and maps `max_tokens` to a length stop. Surfaces (stream, review,
MCP) carry the reason; the web chip shows it in its hover card. Spec 007 is amended.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012); React (web)

**Primary Dependencies**: none new (zod 4 schemas in core)

**Storage**: the `answer` record (spec 007 data-model); one new field with a schema default

**Testing**: vitest — `packages/core/test/{qa-judge,qa-answer,qa-restart,answer}.test.ts`,
`packages/llm-openai/test/openai.test.ts`, `apps/server/test/{config,qa-api,mcp-qa}.test.ts`,
`apps/web/test/*`; e2e and real-gateway runs by the orchestrator

**Project Type**: monorepo: core, adapter, server, web

**Constraints**: no new port method; LLM port shape unchanged; old records read with a null reason

**Scale/Scope**: about 12 source files, 8 test files, 3 spec-007 documents, `docs/deploy.md`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. The reason is a closed enum; no reply text or
  claim is stored or logged. The real-gateway counts on the card hold numbers only.
- **II. Ports and adapters**: PASS. The LLM port is unchanged; the adapter fix is adapter-local.
  The reason type lives in core's domain.
- **III. Gate every write at the tool**: N/A.
- **IV. Cite or abstain**: PASS. Strengthened: a not-verified chip now says why.
- **V. Vertical slices, done in full**: PASS. Core, adapter, server, web, docs and spec amendments
  in one PR.
- **ADR-0010**: extended, not changed. Level 3 keeps its verdicts and its per-answer deadline; the
  record gains a reason and the judge a larger budget. No superseding ADR.
- **ADR-0011**: the answer record stays infra-plane-owned; one additive field.

Post-design re-check: PASS.

## Design

### Domain (`packages/core/src/domain/answer.ts`)

```ts
export const LEVEL3_REASONS = ["parse", "call-failed", "deadline", "missing-chunk", "stopped", "interrupted"] as const;
export type Level3Reason = (typeof LEVEL3_REASONS)[number];

citationEntrySchema = z.object({
  handle, level1, level2,
  level3: z.enum(LEVEL3_VERDICTS),
  /** Why level 3 ended not-verified; null otherwise. Records written before this field read as null. */
  level3Reason: z.enum(LEVEL3_REASONS).nullable().default(null),
});
```

`CitationEntry` is the schema's output type, so `level3Reason` is required. Export both from the
core index. Every object literal that builds a `CitationEntry` now has to set it; that is the
compile-time check SC-003 relies on.

Records are not schema-parsed on read today (TASK-23 adds that), so the view builders normalize:
`level3Reason: c.level3Reason ?? null`.

### Prompt and parse (`packages/core/src/app/qa-prompts.ts`)

- `parseJudgeVerdict(reply): { verdict: "supported" | "unsupported" } | { verdict: "not-verified"; reason: "parse" }`
  — or keep the string return and let the judge map `not-verified` to `parse`; the implementer
  picks the shape that keeps call sites simplest. Regex:
  `/^[\s"'`*_]*(unsupported|supported)(?![a-z])/i`.
- The system prompt is unchanged (it still asks for one word); the budget gives room for a model
  that adds text.

### Judge (`packages/core/src/app/qa-judge.ts`)

- `export const JUDGE_MAX_TOKENS = 256;` `JudgeDeps.maxTokens?: number`.
- `JudgeVerdictEvent` gains `reason: Level3Reason | null`.
- `judgeOne` returns `{ level3, reason }` or `"failed"`:
  missing chunk → `not-verified`/`missing-chunk`; parse miss → `not-verified`/`parse`;
  thrown call → remember the job in a `failed` set and return `"failed"` (no settle; spec 007
  keeps it open to the deadline).
- A call that throws is classified by time: if `deps.clock()` is at or after the judge deadline
  when it throws (the deadline aborted it), it is NOT added to the `failed` set; otherwise it is.
- At the deadline: each still-open job settles `not-verified` with `call-failed` if it is in the
  `failed` set, else `deadline`. Test both: a call that rejects immediately gives `call-failed`;
  a call that hangs until the deadline abort gives `deadline`.
- `setVerdict` writes `level3` and `level3Reason` together.

### Answer loop (`packages/core/src/app/qa.ts`)

- `QaOptions.judgeMaxTokens?: number`, passed to `judgeAnswer` as `maxTokens`.
- Citations created at release: `level3Reason: null`.
- `stopped()`: open citations become `not-verified` with `level3Reason: "stopped"`; the `verdict`
  events carry `reason: "stopped"`.
- `QaEvent` `verdict` data gains `reason`; `CitationView` gains `level3Reason`; `citationView()`
  maps `c.level3Reason ?? null`.

### Recovery (`packages/core/src/app/qa-recover.ts`)

The existing settle of open citations sets `level3Reason: "interrupted"`. No change to when it
runs (TASK-17 owns that).

### Review and MCP

`packages/core/src/app/qa-review.ts` and `apps/server/src/mcp/tools/qa.ts` add `level3Reason`
to the citation views they build.

### OpenAI adapter (`packages/llm-openai/src/adapter.ts`)

- `complete`: read `choices[0]`. If `choices` is not an array or has no first element, raise
  `Invalid` as today. If `message.content` is a string, return it (including `""`). If it is
  `null` or missing, return `""`. Any other type (for example an object) still raises `Invalid`.
- `stream`: `finishReason === "length" || finishReason === "max_tokens"` → `"length"`.

### Server config (`apps/server/src/config.ts`, wiring)

`IP_QA_JUDGE_MAX_TOKENS` with the same zod pattern as `IP_QA_MAX_TURNS` (16 to 4096, default
256, message "must be a whole number from 16 to 4096"). Expose `qaJudgeMaxTokens` and pass it to
`createQa` (`apps/server/src/app.ts` / `qa-wiring.ts`, wherever `createQa` options are built).
Document the variable in the `docs/deploy.md` table, next to `IP_LLM_JUDGE_MODEL`. Do not edit
`deploy/compose.yaml` (TASK-14 owns it).

### Web

- `apps/web/app/lib/qa-stream.ts`: `Level3Reason` type mirrored; citation state gains a
  required (non-optional) `level3Reason: Level3Reason | null` (FR-011); the `verdict` fold sets it from `e.data.reason`; `settleOpen` sets
  `"interrupted"` on chips it settles.
- `apps/web/app/lib/qa-review.ts`: carries `level3Reason` from the review API.
- `apps/web/app/components/ds/citation-chip.tsx`: optional prop `reason?: string | null`; when
  `state === "not-verified"` and a reason is given, the hover card shows "Not verified: <text>"
  using the FR-007 map (put the map in `apps/web/app/lib/` next to the other state text, not in
  the design-system component, so the chip stays generic: the chip receives display text).
- `apps/web/app/components/qa-conversation.tsx`: passes the mapped text.
- The `/design` page's not-verified example may show a reason line; optional.

### Phase boundaries stay green

`CitationEntry` and `CitationView` are consumed by `apps/server` (the MCP tool and the API build
citation views). Adding the required field in Phase 1 can break `tsc -b` for `apps/server` until
Phase 3. So Phase 1's gate is the core package only (`pnpm exec tsc -b packages/core` and the
core vitest project); `pnpm typecheck` and `pnpm check` are gates from Phase 3 on. The web
mirrors its own types, so Phase 4 is independent of the core types at compile time.

### Spec 007 amendments (FR-009, FR-012)

Append dated notes (`> **Amended 2026-12-10 by spec 011 (TASK-16):** …`) after:
- research.md R7: budget 256 configurable, leading-word parse, reasons;
- data-model.md `CitationEntry` paragraph: `level3Reason` and the invariant;
- contracts/qa-surfaces.md events table and `CitationView`: `reason` / `level3Reason`;
- contracts/llm-provider-port.md Rules: a null or missing reply content is an empty reply.

## Project Structure

```text
packages/core/src/domain/answer.ts, src/index.ts
packages/core/src/app/{qa-prompts,qa-judge,qa,qa-recover,qa-review}.ts
packages/llm-openai/src/adapter.ts
apps/server/src/{config,app,qa-wiring}.ts, src/mcp/tools/qa.ts
apps/web/app/lib/{qa-stream,qa-review}.ts (+ reason text map)
apps/web/app/components/{ds/citation-chip,qa-conversation}.tsx
docs/deploy.md
specs/007-cited-qa/{research,data-model}.md, contracts/qa-surfaces.md
```

## Complexity Tracking

None.
