---
task: TASK-88
title: Product information architecture — Estate base with the Inbox as the queue
date: 2026-12-11
status: Direction decided; details open in round 2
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

## Open, for round 2

1. Which page is the landing page: the Inbox or the coverage matrix.
2. How the assistant panel relates to the command bar and to the full Ask screen.
3. The round-1 weak spots recorded on the card (diff removal contrast, overloaded dashed circle,
   everything-is-solid-blue ranking, two inbox items for one decision, no home for expiry).

## What the build inherits

The product design spec is `docs/design/product/SPEC.md`, written after round 2 against this
record.
