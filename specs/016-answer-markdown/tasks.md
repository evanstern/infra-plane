# Tasks: Markdown in answers

**Input**: `specs/016-answer-markdown/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator.

## Phase 1: Core and server — headings, abbreviations, the heading flag (US1, US3)

- [x] T001 Add failing tests in `packages/core/test/sentences.test.ts`: a markdown heading and a bold heading end at their newline without a blank line; a heading streamed in pieces is not released early; `e.g.`, `i.e.`, `cf.`, `vs.` do not split
- [x] T002 Add failing tests in `packages/core/test/{qa-answer,qa-abstain}.test.ts`: heading entries are not uncited and have no citations; a heading with a marker is an ordinary sentence; a headings-only answer abstains `no-support`; the `sentence` event carries `heading`
- [x] T003 Implement the splitter changes and `isHeadingLine` / `stripHeading` in `packages/core/src/domain/sentences.ts`; add `SentenceEntry.heading` in `packages/core/src/domain/answer.ts`
- [x] T004 Build heading entries, carry `heading` on the event and views, and make abstention ignore headings in `packages/core/src/app/{qa,qa-review}.ts`; add `heading` to `apps/server/src/mcp/tools/qa.ts`; core and server tests pass

## Phase 2: Web — render the safe subset (US1, US2)

- [ ] T005 Add failing tests: `apps/web/test/inline-markdown.test.ts` for bold, `__bold__`, inline code, link text only, unmatched markers dropped, `<tag>` as text; `apps/web/test/qa-conversation.test.tsx` for a heading label without an uncited badge, bold and code with a chip, and a list item without its raw marker
- [ ] T006 Implement `apps/web/app/lib/inline-markdown.ts`, the `heading` field in the web types, and the rendering in `apps/web/app/components/qa-conversation.tsx` per plan.md; tests pass

## Phase 3: Polish & Cross-Cutting Concerns

- [ ] T007 Append the dated amendment notes to `specs/007-cited-qa/spec.md` (FR-024), `data-model.md` (SentenceEntry) and `contracts/qa-surfaces.md` (sentence event)
- [ ] T008 Run `pnpm check` and `bash scripts/check-denylist.sh`
- [ ] T009 E2E in light and dark against a fresh demo stack (orchestrator)

## Dependencies

- Phase 1 first; Phase 2 consumes the `heading` field on the wire.
- Dispatches: Phase 1 alone; Phase 2 with T007-T008 (recorded grouping: the notes are short prose).
