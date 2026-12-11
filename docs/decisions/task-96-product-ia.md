---

task: TASK-96
title: Product information architecture — Estate base with the Inbox as the queue
date: 2026-12-11
status: Decided
decided-by: operator
---

# Product information architecture: Estate with an Inbox

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
the pdlc design-rounds convention of `docs/decisions/<task>-<topic>.md`.

## Decision

From design round 1 ([brief](../design/product/round-1/BRIEF.md),
[overview](../design/product/round-1/index.html)) the operator chose a hybrid of **C, Estate** and
**B, Inbox** (2026-12-11):

> "I really like Option B + C (C is great and almost exactly what I want, but B does a good job
> as the queue of items to look at)."

- **C is the base.** The estate tree, entity pages with tabs, the coverage matrix and the command
  bar are the structure of the product.
- **B supplies the queue.** The ranked attention inbox, with its evidence view and its next
  action, is how the product says what needs the operator.

## Rejected direction

- **A, Console.** Not chosen. Its round-1 risks stand: about twenty-eight destinations, two
  navigation columns on Ask, and an Overview that spreads the same nine items over four panels.
  Do not grow the top bar or the tree into a sidebar of sections.

## New requirement from the operator (same message)

An **assistant panel**: the chatbot available on any page as a right-side pop-out, given context,
tools and capabilities that fit the view it is opened on. The operator flagged it as an idea to
consider, not a settled design. Round 2 draws it.

The operator also asked for a design and feature analysis of the assistant's and agents' tools,
capabilities, MCP servers and custom answer displays (tables, charts, diagrams), all behind ports
and adapters. That analysis runs in a separate thread and its findings roll back into the spec.
Round 2 shows where such displays and tools appear; it does not decide the set.

## Round 2: confirmed, with the operator's answers (2026-12-11)

Round 2 ([brief](../design/product/round-2/BRIEF.md),
[amendment](../design/product/round-2/AMENDMENT.md),
[overview](../design/product/round-2/index.html)) drew the hybrid on the assistant capabilities
proposal (`docs/design/assistant/capabilities.md`) and the built backup proof. The operator
answered its nine open decisions in the thread. Decisions 1 to 5 and 7 belong to TASK-89, which
turns them into ADRs; they are recorded here as the operator's word, not as ADRs.

| #   | Decision                             | Operator's answer                                                                                                                          |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | How the assistant writes own records | "Go with you rec": one confirm in chat, listing every record                                                                               |
| 2   | What a profile does to tools         | "Sounds good": prioritise reads, restrict writes to the view                                                                               |
| 3   | The NAS adapter                      | Agreed: in-process, read-only, behind a Storage port. The port must allow several adapters and instances                                   |
| 4   | Diagrams in chat                     | Agreed: structured graphs                                                                                                                  |
| 5   | Pass-through MCP tools               | After the auth gateway (TASK-73). "Make sure that we update plans accordingly and don't forget it"                                         |
| 6   | Approval in chat                     | "Yes, this is right": non-destructive plans approvable in the block once the raw change is opened; destructive plans only on the plan page |
| 7   | Starting an agent run                | As drawn for now (its own "starts a run" mark); the operator evaluates it live                                                             |
| 8   | Landing page                         | Inbox                                                                                                                                      |
| 9   | Docked or overlay                    | Docked by default, with a toggle in the product to switch the panel to overlay                                                             |

### Required change from the operator's review

"Tools here" sits at the top of the conversation and scrolls away; after a page change it updates
out of sight. The operator rejected both clearing the chat on navigation and pinning the whole box.
Resolution, to be drawn and specified:

- A one-line **context bar** stays pinned under the panel header: the view's name and its tool
  count. It expands to the "Tools here" list on demand and collapses again.
- On a page change, the conversation gains a **"Now looking at" card at the bottom**, where the
  reader is, carrying that view's suggested prompts. The suggestions also sit above the prompt
  field while the conversation is at its end.
- The conversation is never cleared by navigation.

## Orchestrator's calls (the operator may overrule in review)

1. A record confirmation and a plan block must not look alike: the confirmation is a compact
   inline block with no card frame and no band; only a plan uses the plan card.
2. The header must not crowd between the drawn widths: below about 1280 px the top bar links
   collapse into a menu before the Assistant button is squeezed.
3. The docked panel hides the estate tree under 1600 px (a Tree button opens it as a drawer).

## What the build inherits

The product design spec is `docs/design/product/SPEC.md`, written against this record.
