# Feature Specification: Markdown in answers — headings are labels, a safe subset renders

**Feature Branch**: `task-22-answer-markdown`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-22, finding F10 of the TASK-13 refactor triage
(`docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`), and operator
checkpoint OC-2 of `docs/design/qa-debt-sweep-2026-12-10-runbook.md`, **decided 2026-12-10 by
the operator: render a safe subset** — bold, inline code and lists render; headings become plain
section labels and are never flagged uncited; no raw HTML and no links from model text.

Real models answer in markdown although the system prompt asks for plain sentences. Today:

- A heading line (`## Backups`) or a bold-only line (`**Backups**`) becomes its own sentence with
  no marker, so it is flagged "uncited" (spec 007 FR-024) although it makes no claim
  (`packages/core/src/domain/citation-checks.ts`).
- A heading with no blank line after it is merged into the next sentence.
- The splitter ends a sentence after an abbreviation such as `e.g.`.
- The web page shows raw `**` and backticks (`apps/web/app/components/qa-conversation.tsx`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Headings are labels, not uncited claims (Priority: P1)

The model answers with `## Backups` then two cited sentences. The page shows "Backups" as a
section label, and no uncited flag.

**Acceptance Scenarios**:

1. **Given** a line `## Backups` (any level 1 to 6), **Then** it is released as a heading: no
   citations, not uncited, text "Backups" shown as a label.
2. **Given** a line that is only bold (`**Backups**` or `**Backups:**`, also `__…__`), **Then** it
   is a heading.
3. **Given** a heading followed directly (single newline) by a sentence, **Then** the heading and
   the sentence are separate entries.
4. **Given** a heading line that carries a `[Sn]` marker, **Then** it is an ordinary sentence
   (it makes a cited claim).
5. **Given** an answer whose only released lines are headings, **Then** the turn abstains with
   `no-support`, as an empty answer does today.

---

### User Story 2 - The page shows formatting, never raw markers (Priority: P1)

**Acceptance Scenarios**:

1. **Given** `**Nightly** backups run at 02:00 [S1].`, **Then** "Nightly" renders bold, the chip
   renders, and no `**` is visible.
2. **Given** `` Run `restic check` weekly [S2]. ``, **Then** `restic check` renders as inline code.
3. **Given** a list item sentence `- Backups run nightly [S1].` or `2. Then …`, **Then** it renders
   as a list item (bullet or its number), without the raw marker characters.
4. **Given** a markdown link `[the runbook](https://example.internal/x)`, **Then** only "the
   runbook" renders, as plain text, with no link.
5. **Given** an unmatched `**` or backtick, **Then** it is not shown.
6. **Given** any `<tag>` in model text, **Then** it renders as text (React escaping), never HTML.

---

### User Story 3 - Abbreviations do not split sentences (Priority: P2)

**Acceptance Scenarios**:

1. **Given** `Use a tool, e.g. restic, for backups [S1].`, **Then** it is one sentence.
2. **Given** `i.e.`, `cf.` or `vs.` inside a sentence, **Then** no split.

### Edge Cases

- Headings stream in: the splitter must not release a heading before its line ends.
- Level 1 and level 2 checks are unchanged for ordinary sentences; a heading has no checks.
- Stored text keeps the model's markdown; rendering happens in the web app. MCP returns the
  stored text and the heading flag.
- Records written before this change have no heading flag; they read as `false`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A line is a heading when, trimmed, it matches `^#{1,6}\s+\S` or is wholly wrapped in
  `**…**` or `__…__` (an optional trailing `:` inside or outside the wrapper), and contains no
  `[Sn]` marker.
- **FR-002**: The splitter MUST end a heading at its newline, whether or not a blank line follows.
- **FR-003**: The splitter MUST NOT end a sentence at the `.` of `e.g.`, `i.e.`, `cf.` or `vs.`
  (any case).
- **FR-004**: `SentenceEntry` MUST gain `heading: boolean` (schema default `false`). A heading
  entry has `uncited: false`, `droppedMarkers: 0`, `citations: []`, and `text` with the heading
  markers removed (`#`s, wrapping `**`/`__`, trailing `:` kept as written is allowed).
- **FR-005**: Abstention MUST ignore headings: an answer with no non-heading sentence abstains
  `no-support`; the `uncited` / `all-citations-failed` rules count non-heading sentences only.
- **FR-006**: The `sentence` event, the review API and the MCP answer view MUST carry `heading`.
- **FR-007**: The web app MUST render: a heading as a section label; `**x**`/`__x__` as bold;
  `` `x` `` as inline code; a leading list marker as a list item; a markdown link as its text
  only; unmatched markers removed. No `dangerouslySetInnerHTML`. Markers `[Sn]` still become
  chips, and inline formatting is parsed within the text between chips.
- **FR-008**: Spec 007 MUST get dated amendment notes: FR-024 (headings are labels, not uncited
  claims), data-model `SentenceEntry.heading`, and contracts/qa-surfaces.md (`sentence` event
  `heading`; text may contain the rendered subset).

## Success Criteria *(mandatory)*

- **SC-001**: Tests cover a bold heading, a markdown heading and an abbreviation (`e.g.`), plus
  the rendering cases in US2.
- **SC-002**: `pnpm check` and the e2e suite (light and dark) pass.

## Assumptions

- The answering prompt is unchanged; the system accepts the markdown models write.
- Emphasis with single `*`/`_` is not in the subset; it renders with the markers removed only
  when they are unmatched pairs would otherwise show (implementation may leave `*x*` as plain
  `x`).
