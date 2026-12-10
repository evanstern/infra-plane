---

number: 0019
title: Chat components from AI Elements patterns in a shared UI package
date: 2026-12-10
status: Proposed
tags: [architecture, web, design]
---

# ADR-0019: Chat components from AI Elements patterns in a shared UI package

## Context

The chat surfaces are hand-built (`qa-conversation.tsx`, `ds/citation-chip.tsx`). AI Elements
is a set of patterns in the shadcn/ui documentation, each composed from shadcn/ui components.
There is no package: the code is copied into the project and owned there. Each pattern exists
in Base UI, Radix UI and React Aria variants.

The web app's primitives are the Radix build (`radix-ui`, style `new-york`). The patterns that
map onto infra-plane are Chat and Message (the thread and one turn), Prompt Input (the question
field), Inline Citation and Sources (the base of the citation chip and the searched-sources
line), Confirmation (the ADR-0009 approval gate, in chat), and Plan, Task and Tool (lifecycle
plans, when actions arrive in chat). Reasoning is not used until a model's reasoning is exposed.

Inline Citation is a hover card showing a title, a host name and a link. ADR-0010 requires
more: the level-3 state, the version, the last-updated time and a stale badge.

## Decision

1. Chat surfaces are built from AI Elements patterns, in the Radix variant, copied into the
   shared UI package (ADR-0020).
2. Where a pattern shows less than an accepted ADR requires, the pattern is extended. Inline
   Citation is a base to extend, not a replacement for `ds/citation-chip.tsx`.
3. The Signal direction (TASK-9) governs appearance. Copied patterns take their colours from
   the shadcn CSS variables, which already resolve to the Signal tokens. They pass
   `pnpm tokens` and the contrast pairs like any other component.
4. The accessibility fixes from spec 019 (keyboard-reachable source link, scoped live region)
   are requirements on the rebuilt components, not behaviour the patterns give for free.
5. The rebuilt chat screen is a design-rounds task, because its layout is a choice the operator
   makes by looking at options.

## Consequences

- The copied code is ours to maintain; upstream pattern changes arrive only by deliberate copy.
- The chat screen follows a known component structure instead of a bespoke one.
- Extensions to the patterns must stay visibly separate from the copied base, so a later
  re-copy is possible.
- The chat screen cannot be specified until design rounds end.

## References

- ADR-0009 (gate writes at the tool), ADR-0010 (citation strategy), ADR-0018 (chat client),
  ADR-0020 (workspace layout).
- `docs/decisions/task-30-chat-stack-and-monorepo.md`, decision D2 and Q4.
- `docs/decisions/task-9-design-direction.md`.
- AI Elements: <https://ui.shadcn.com/docs/ai-elements>.
- specs/019-qa-web-fixes.
