# Implementation Plan: MCP parity

**Branch**: `task-27-mcp-parity` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/017-mcp-parity/spec.md`

## Summary

Replace the inline citation builder in MCP `ask_question` with core's `citationView`, and add a
`get_answer_freshness` MCP tool over the existing `qaService.freshness`. Server plus a core export.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012)

**Primary Dependencies**: none new

**Storage**: unchanged

**Testing**: vitest — `apps/server/test/mcp-qa.test.ts` (and `qa-api.test.ts` helpers for the SSE
side)

**Project Type**: monorepo; `apps/server`, `packages/core` (export only)

**Constraints**: core `qa.ts` changes are exports only (runbook footprint)

**Scale/Scope**: 2 to 3 source files, 1 test file, 1 contract note

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS.
- **II. Ports and adapters**: PASS. No port change.
- **III. Gate every write at the tool**: PASS. The new tool is read-only and audited.
- **IV. Cite or abstain**: PASS. Agents get the same citation view and can check freshness
  (FR-031).
- **V. Vertical slices, done in full**: PASS.
- **ADRs**: ADR-0013 (agent identity) and ADR-0010 unaffected.

Post-design re-check: PASS.

## Design

- `packages/core/src/index.ts`: export `citationView` and `CitationView` if missing.
- `apps/server/src/mcp/tools/qa.ts`:
  - `ask_question`: `citations = answer.retracted ? [] : unique handles → citationView(h, c)`.
  - Register `get_answer_freshness` after `get_answer`, `annotations: readOnly`,
    `target: (a) => ({ answerId: a.answerId })`, handler
    `refuse(async () => ({ items: await services.qaService.freshness(caller.actor, args.answerId) }))`.
  - Description: "Reads the freshness of each cited reference of one answer you asked: fresh,
    stale (with the cited and current versions), unknown, or as-of for live state."
- Test parity: in `mcp-qa.test.ts`, run a turn via MCP and one via the SSE route on the same
  fixture with the same scripted model and sources; compare citation arrays after removing nothing
  (handles restart per conversation, so both start at S1). If ids or times differ, compare the
  fields listed in spec US1.

## Project Structure

```text
packages/core/src/index.ts
apps/server/src/mcp/tools/qa.ts
apps/server/test/mcp-qa.test.ts
specs/007-cited-qa/contracts/qa-surfaces.md (note)
```

## Complexity Tracking

None.
