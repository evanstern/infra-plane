---

task: TASK-36
title: Chat screen layout — History rail
date: 2026-12-10
status: Decided
decided-by: operator
---

# Chat screen layout: History rail

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
the pdlc design-rounds convention of `docs/decisions/<task>-<topic>.md`. The architecture it
sits on is ADR-0018 (`useChat`) and ADR-0019 (AI Elements patterns).

## Decision

The operator chose **Option C, History rail**, from design round 1 (decision card, 2026-12-10).

- Option file: [`docs/design/chat/round-1/option-c.html`](../design/chat/round-1/option-c.html)
- Overview of all three: [`round-1/index.html`](../design/chat/round-1/index.html)
- Brief: [`round-1/BRIEF.md`](../design/chat/round-1/BRIEF.md)
- The pages are self-contained and open from disk.

### What History rail is

- **Three regions.** The app shell on top; a rail of conversations on the left; the
  conversation in the middle with the prompt docked at its bottom.
- **The rail.** A "New conversation" button, then recent conversations, newest first, each with
  its first question and its age and turn count. The current conversation is marked. On a narrow
  screen the rail collapses behind a button.
- **The answer.** Sentences with citation chips at their ends. Under the answer, one line names
  the sources and a row of pills counts the citations by state.
- **Citation detail lives in the chip's card**, not in a list or a pane: excerpt, source,
  version, last updated, verdict, freshness, link to the original.

## Rejected directions

The operator selected C without stating reasons for the rejections. The reasons below are each
option's own round-1 risk, which the selection did not overrule.

- **A, Column.** The evidence shares the answer's scroll: an open Sources list is longer than
  the answer it proves. Do not add a per-answer expandable source list to C to compensate; the
  card is where detail lives.
- **B, Evidence pane.** It needs a "selected answer" that must stay in step with scroll, and on
  a narrow screen it gains nothing over A. The orchestrator recommended B; the operator chose C.
  Do not grow the sources line into a side pane.

## Resolved from existing artifacts (not re-asked)

1. **How the card opens.** The round-1 page opens the card on hover and on keyboard focus. Spec
   019 already decides this and is binding: hover opens the hover card; the hover card does not
   open on focus; Enter, Space or click opens a modal popover with the same content (FR-001 to
   FR-003). The build keeps `ds/citation-chip.tsx` and its behaviour. This also answers the
   round's touch concern: a tap opens the popover.
2. **What the card shows.** ADR-0010 item 4 and spec 007 FR-025 list the fields. The round-1
   card is a picture of them, not a new list.
3. **Wording and states.** The current screen's wording for abstain, retracted, cut-off, error
   and interrupted is kept. The round reused it on purpose.

## Orchestrator's calls (the operator may overrule in review)

1. **The rail does not replace the Conversations page.** The rail shows the first page of the
   conversation list and ends with an "All conversations" link. `/conversations` stays as it is,
   with paging. Reason: the page exists, is tested and is in the e2e walk; the rail is a
   shortcut, and making it page would rebuild that page in 248 px.
2. **The sources line and the count pills are new.** They are built from data the stream already
   carries (`data-sources` and the citations); no API change.
3. **Lines the round invented** (the stream status line, reason lines for unsupported and
   not-verified in the card) are not adopted where the current screen already has wording.

## What the build inherits

The spec for TASK-36 is `specs/029-chat-history-rail`. It is written against this record.
