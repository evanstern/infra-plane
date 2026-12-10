# Implementation Plan: Q&A web fixes

**Branch**: `task-25-qa-web-fixes` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

## Summary

Four web fixes in the Q&A page: a keyboard popover on the citation chip (OC-6), live regions
scoped to status lines, `ask()` rejecting on an early stream end, and tokens plus a single
freshness hook per answer. Web only.

## Technical Context

**Language/Version**: TypeScript, React 19, React Router 7, Tailwind 4

**Primary Dependencies**: `radix-ui` (HoverCard, Popover); none new

**Testing**: vitest + Testing Library — `apps/web/test/citation-chip.test.tsx`,
`qa-conversation.test.tsx`, `citation-freshness.test.tsx`, and a new or existing session test
for `ask()`

**Project Type**: `apps/web` only

**Constraints**: runbook footprint — `apps/web/app/components/{ds/citation-chip,qa-conversation}.tsx`,
`apps/web/app/lib/qa-session.ts`, `apps/web/app/styles/tokens.css` (`@theme` only) and web tests

## Constitution Check

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS.
- **II. Ports and adapters**: PASS. No port change.
- **III. Gate every write at the tool**: PASS. No write.
- **IV. Cite or abstain**: PASS. Citations become reachable by keyboard.
- **V. Vertical slices, done in full**: PASS.
- **Design system (spec 002)**: tokens only; the token gate runs in `pnpm check`.

Post-design re-check: PASS.

## Design

- **Chip (`citation-chip.tsx`)**:
  - Extract `CitationCard` (the current `HoverCard.Content` body) as a component.
  - Keep `HoverCard.Root` controlled: `open={hoverOpen && !popoverOpen}`.
  - Wrap with `Popover.Root` (`modal`, controlled `popoverOpen`). Compose the triggers:
    `HoverCard.Trigger asChild` > `Popover.Trigger asChild` > the existing `<button>`.
  - Popover content: same classes and `data-theme` copy as the hover card, `data-slot="citation-popover"`.
    Radix returns focus to the trigger on close.
  - Call `onOpen` when either opens.
- **Live regions (`qa-conversation.tsx`)**: remove `aria-live` from the answer `div`; add
  `role="status"` to the searching line.
- **Freshness**: call `useFreshness(turn.answerId)` once in `TurnView`; pass `{ onOpen, of }` to
  `SentenceText` as a prop (keep `answerId` prop meaning, or replace it with the freshness prop;
  update its callers and tests).
- **`ask()` (`qa-session.ts`)**: in `.finally`, when `id` is still null and the promise has not
  rejected, reject with `new Error("The stream ended before the server claimed the turn.")`.
  `QaConversation.submit` already shows a rejection through `refusalText`.
- **Tokens**: map each arbitrary value in the two Q&A components as follows.

  | Now | Then |
  | --- | --- |
  | `h-[18px]` | `h-4.5` |
  | `gap-[3px]` | `gap-0.75` |
  | `w-[340px]` | `w-85` |
  | `max-w-[90vw]` | `max-w-card`, from a new `@theme` token `--container-card: 90vw` |
  | `max-w-[66ch]` | `max-w-answer`, from a new `@theme` token `--container-answer: 66ch` |
  | `leading-[1.7]` | `leading-answer`, from a new `@theme` token `--leading-answer: 1.7` |
  | `align-[2px]` | unchanged, with a comment: no vertical-align token exists |

  Computed values stay the same. Check the built CSS for each new utility.

## Project Structure

```text
apps/web/app/components/ds/citation-chip.tsx
apps/web/app/components/qa-conversation.tsx
apps/web/app/lib/qa-session.ts
apps/web/app/styles/tokens.css (@theme only)
apps/web/test/*.test.tsx
```

## Complexity Tracking

None.
