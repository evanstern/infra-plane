# Chat screen, design round 1: brief

Task: TASK-36 (rebuild the chat screen on `useChat` and AI Elements; ADR-0018, ADR-0019).
Opened 2026-12-10 on the operator's word ("I suggest we detour into a design rounds").

## The question

One thing is open: the **layout** of the chat screen. Everything else is decided. The visual
language is Signal ([decision](../../../decisions/task-9-design-direction.md)); the components are
AI Elements patterns restyled to Signal (ADR-0019); the stream is sentence-level with citations
on each sentence (spec 028); accessibility follows spec 019.

## The form of the round

Following the TASK-9 round: three static pages, one per option, plus an overview. The pages are
mock-ups, not the product. They use the real Signal tokens and follow AI Elements anatomy
(Conversation, Message, Prompt Input, Inline Citation, Sources) so that the chosen layout can be
built from those patterns without a second translation. No `useChat` and no server in the round:
the layout is the question, and the stream format is already proven by spec 028.

Each page is **self-contained** (one HTML file, styles and script inline, no network request) so
it opens from disk and can be handed over as a file.

## The options

- **A, Column.** One centred reading column. Citations are chips at the end of each sentence.
  Each answer carries its own collapsible "Sources" list underneath. The prompt is docked at the
  bottom. History is a separate page, as today.
- **B, Evidence pane.** Conversation on the left, a persistent evidence pane on the right. The
  pane lists the sources of the selected answer with each citation's verdict and freshness.
  Selecting a chip highlights its source in the pane, and the reverse. Below a medium width the
  pane becomes a drawer.
- **C, History rail.** A rail of past conversations on the left, the conversation in the middle.
  Citations are chips that open a hover card with the excerpt, verdict and freshness. Sources are
  summarised in a line under the answer. The rail collapses on narrow screens.

## What every option must show, with the same fixture

So that the options differ in layout only, each page shows the same conversation and the same
states, switchable on the page:

1. Empty conversation with the prompt.
2. Streaming: question sent, sources found, first sentences arrived, verdicts still checking.
3. Answered: every state of the citation family (supported, unsupported, checking, stale).
4. Abstained ("No answer" with the reason and what was searched).
5. Retracted answer, and a cut-off answer.
6. Error (model unavailable) and an interrupted stream.
7. A second turn in the same conversation, to show rhythm and scroll.

Also on every page: light and dark theme, a narrow (390 px) and a wide (1440 px) view, visible
keyboard focus, and the citation chip of the design system unchanged in meaning.

Fixture content uses placeholders only (`example.internal`, `vm-example-01`); no site data.

## How the operator compares

The overview page states each option's thesis, its main risk, and links the three pages. The
orchestrator attaches screenshots of the answered and streaming states, wide and narrow.

## What the round ends with

The operator picks one option (or asks for a second round). The pick, the rejected options and
any required changes are recorded in `docs/decisions/task-36-chat-layout.md`, and the spec for
TASK-36 is written against the pick.
