# Implementation Plan: Markdown in answers

**Branch**: `task-22-answer-markdown` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/016-answer-markdown/spec.md`

## Summary

Core: the splitter cuts headings at their newline and ignores four abbreviations; a heading
detector marks heading entries (`SentenceEntry.heading`), which skip citation checks and are
ignored by abstention; the flag travels on every surface. Web: a small inline renderer for the
safe subset (bold, inline code, list items, link text) and a section-label style for headings.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012); React (web)

**Primary Dependencies**: none new (no markdown library; the subset is small and must never emit
HTML)

**Storage**: `answer` record; one additive field with a schema default

**Testing**: vitest — `packages/core/test/{sentences,citation-checks,qa-answer,qa-abstain}.test.ts`,
`apps/server/test/{qa-api,mcp-qa}.test.ts`, `apps/web/test/qa-conversation.test.tsx` (+ a renderer
unit test); e2e by the orchestrator

**Project Type**: monorepo: core, server, web

**Constraints**: design-system tokens only (`pnpm tokens`); no `dangerouslySetInnerHTML`

**Scale/Scope**: about 6 source files, 6 test files, 3 spec-007 notes

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. Test strings use placeholders.
- **II. Ports and adapters**: PASS. No port change.
- **III. Gate every write at the tool**: N/A.
- **IV. Cite or abstain**: PASS. Only lines that make no claim (headings) are exempt from the
  uncited flag; a heading with a marker is a claim and is checked. Abstention still requires a
  passing citation on a non-heading sentence.
- **V. Vertical slices, done in full**: PASS.
- **ADR-0010**: unaffected (citation levels unchanged).

Post-design re-check: PASS.

## Design

### Splitter (`packages/core/src/domain/sentences.ts`)

- `HEADING_LINE` per FR-001 (export a `isHeadingLine(line)` helper from the domain).
- In `cut`: if the first line of `buf` (up to `\n`) is a heading, return it as a sentence at the
  newline; if no newline yet and not `final`, wait (return null). The heading line is not passed
  through `takeLeadingMarkers` as a claim (markers on the next line belong to the next sentence).
- In the terminator branch: when `ch === "."` and the text up to `i` ends with
  `/\b(?:e\.g|i\.e|cf|vs)$/i`, continue scanning instead of cutting.

### Heading entries (`packages/core/src/domain/{answer,citation-checks}.ts`, `app/qa.ts`)

- `sentenceEntrySchema.heading: z.boolean().default(false)`.
- Where `qa.ts` checks each released sentence: if `isHeadingLine(raw)`, build the entry with
  `heading: true`, `uncited: false`, `droppedMarkers: 0`, `citations: []`, and text with the
  markers stripped (`stripHeading`). Otherwise as today with `heading: false`.
- Abstention (`qa.ts`, around the `sentences.length === 0` / `passing` / `attempted` checks): use
  only non-heading sentences.
- `sentence` event data and `qa-review` / MCP views carry `heading` (`?? false` on read).

### Web (`apps/web/app/...`)

- `apps/web/app/lib/inline-markdown.ts`: `renderInline(text): ReactNode[]` — tokens for `**x**` /
  `__x__` → `<strong>`, `` `x` `` → `<code>`, `[t](u)` → `t`, unmatched `**`/`__`/`` ` `` dropped.
  Pure and unit-tested.
- `SentenceText` in `qa-conversation.tsx`: after splitting on `[Sn]`, pass each text part through
  `renderInline`; detect a leading list marker (`- `, `* `, `+ `, `\d+[.)] `) on the sentence and
  render the item with a bullet or its number (an element with a `data-slot="list-item"` hook),
  without the raw characters.
- Heading entries render as a section label (`data-slot="section-label"`), styled with existing
  design-system tokens (a muted, semibold label); no uncited badge.
- The mirrored web types gain `heading: boolean` (required).

### Spec 007 amendments

Dated notes (`> **Amended 2026-12-10 by spec 016 (TASK-22):** …`) after FR-024 in spec.md, after
the `SentenceEntry` paragraph in data-model.md, and after the `sentence` event row in
contracts/qa-surfaces.md.

## Project Structure

```text
packages/core/src/domain/{sentences,answer,citation-checks}.ts
packages/core/src/app/{qa,qa-review}.ts
apps/server/src/mcp/tools/qa.ts
apps/web/app/lib/{inline-markdown,qa-stream}.ts
apps/web/app/components/qa-conversation.tsx
specs/007-cited-qa/{spec,data-model}.md, contracts/qa-surfaces.md
```

## Complexity Tracking

None.
