# Feature Specification: Q&A web fixes — keyboard source link, scoped live region, ask hang, tokens

**Feature Branch**: `task-25-qa-web-fixes`

**Created**: 2026-12-10

**Status**: Draft

**Input**: TASK-25. Findings F15, F16, F25 and F26d of the TASK-13 refactor triage
(`docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md`). Runbook
`docs/design/qa-debt-sweep-2026-12-10-runbook.md`, Lane 3.

**Operator decision OC-6 (2026-12-10)**: Enter or Space on a focused chip opens a focus-trapped
popover with the source link. Escape closes it and returns focus to the chip. Mouse hover keeps
today's behaviour.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A keyboard user opens a citation's source (Priority: P1)

The chip's hover card renders in a portal and closes on blur. Tab never reaches "Open original"
(F15).

**Independent Test**: tab to a chip, press Enter, tab to the link.

**Acceptance Scenarios**:

1. **Given** a focused chip, **When** the user presses Enter or Space, **Then** a popover opens
   with the same content as the hover card, and focus moves into it.
2. **Given** the popover is open, **When** the user presses Tab, **Then** focus stays inside the
   popover and reaches "Open original" when the citation has a link.
3. **Given** the popover is open, **When** the user presses Escape, **Then** it closes and focus
   returns to the chip.
4. **Given** a mouse user, **When** the pointer rests on a chip, **Then** the hover card opens as
   today.
6. **Given** keyboard focus alone (Tab, or Escape returning focus), **Then** no card opens. The
   hover card opens on pointer hover only; the popover is the keyboard path.
7. **Given** the popover, **Then** it is a dialog labelled "Citation <handle> details".
5. **Given** the popover or the hover card opens, **Then** freshness loads as today (`onOpen`).

### User Story 2 - A screen reader hears status, not the whole answer again (Priority: P1)

The whole answer is `aria-live`, so each level-3 verdict re-announces it (F15).

**Independent Test**: render a turn and read the live regions.

**Acceptance Scenarios**:

1. **Given** a turn, **Then** the answer container is not a live region and has no live-region
   ancestor inside the turn.
2. **Given** status lines ("Searching sources...", cut-off, retracted, abstain), **Then** each is
   `role="status"`. Error lines stay `role="alert"`.
3. **Given** a chip's verdict changes, **Then** no live region's content changes.
4. **Given** a turn, **Then** it holds one visually hidden `role="status"` node, mounted with the
   turn, which reads "Answer finished." once a streamed answer with sentences reaches a final
   status. A screen-reader user hears that the answer arrived without hearing it twice.

### User Story 3 - A stream that ends early does not hang the ask button (Priority: P1)

`ask()` never settles when the stream ends before a `turn` event, so the button stays on
"Asking…" (F16).

**Acceptance Scenarios**:

1. **Given** the stream ends normally before any `turn` event, **Then** `ask()` rejects with an
   `Error` whose message says the stream ended before the server claimed the turn.
2. **Given** the stream fails before any `turn` event, **Then** `ask()` rejects with that failure,
   as today.
3. **Given** the rejection, **Then** the page leaves the busy state and shows the message as a
   refusal.

### User Story 4 - Q&A components use tokens; freshness loads once per answer (Priority: P2)

Arbitrary values and per-sentence freshness hooks (F25, F26d).

**Acceptance Scenarios**:

1. **Given** the Q&A components (`citation-chip.tsx`, `qa-conversation.tsx`), **Then** they hold
   no arbitrary Tailwind value except two, each with a comment: the chip's `align-[2px]` baseline
   nudge (no vertical-align token exists) and `grid-cols-[max-content_1fr]` (no grid-template
   token exists; `plan-card.tsx` uses the same pattern).
2. **Given** an answer with several sentences and chips, **When** chips of different sentences
   open, **Then** `loadFreshness` is called once for that answer.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Activating a chip (Enter, Space or click) MUST open a modal popover that traps focus
  and holds the hover card's content (FR-025 of spec 007). Escape MUST close it and return focus
  to the chip.
- **FR-002**: Hovering a chip MUST keep opening the hover card. The hover card MUST NOT open
  on keyboard focus, and MUST NOT open while the popover is open.
- **FR-003**: The card content MUST live in one component used by both the hover card and the
  popover, so FR-025's fields cannot drift between them.
- **FR-004**: The answer container in `TurnView` MUST NOT be a live region. The searching line
  MUST be `role="status"`. Each turn MUST hold one persistent visually hidden status node that
  announces "Answer finished." (US2.4).
- **FR-005**: `ask()` MUST reject when the stream settles before a `turn` event.
- **FR-006**: The Q&A components MUST use scale utilities or named `@theme` tokens in place of
  arbitrary values. New tokens go in the `@theme` block of `apps/web/app/styles/tokens.css`.
  Inline styles keep only `var()` references to defined tokens; this is the design-system pattern
  `status-badge.tsx` shares, and `scripts/check-tokens.mjs` checks it. This is a recorded
  deviation from F25's wording ("inline colours"): the inline values are token references, not
  colour literals.
- **FR-007**: Freshness MUST be one hook per answer, in `TurnView`, passed to each sentence.

## Success Criteria *(mandatory)*

- **SC-001**: A test drives the chip by keyboard: Enter opens, Tab reaches the link, Escape
  returns focus.
- **SC-002**: A test shows the answer container is not live and the status line is.
- **SC-003**: A test shows `ask()` rejects on an early end.
- **SC-004**: A test shows one `loadFreshness` call for two chips in two sentences.
- **SC-005**: `pnpm check` passes, with the token gate; e2e light and dark pass.

## Assumptions

- `radix-ui` (already a dependency) provides `Popover` with a modal mode.
- The visual look of the chip and the card does not change beyond rounding to the scale.
