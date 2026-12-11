---

number: 0025
title: Assist profiles per view
date: 2026-12-11
status: Proposed
tags: [architecture, assistant, ui, profiles]
---

# ADR-0025: Assist profiles per view

## Context

The operator wants the assistant on any page as a pop-out, given context and tools that fit
the view it is opened on. With one registry (ADR-0022) the tool set could grow past what a
model picks from reliably, and no view should get bespoke tools. The product design also
confirmed where the view's context is shown, which differs from the capabilities proposal.

## Decision

1. **Each route exports a profile as data:** an `id`, a `context` schema, `tools`, `intents`,
   `suggestions` and a `preamble` of two or three sentences on what the view is for.
2. **The pop-out reads the deepest matched route's profile.** A view with no profile gets
   the base set, and the context bar says "base tools".
3. **A profile prioritises reads and restricts writes to the view.** Operator, round 2
   answer 2: "Sounds good". Reads are put first, not removed. A view's `record` operations
   and plan kinds are only those that fit the view.
4. **Every profile includes the base set:** knowledge search and fetch, get entity, history
   events, `show`, and `ui.navigate`.
5. **A turn sees at most about 15 tools.** A profile may hold more; the turn takes the
   profile's priority order. An eval checks tool choice (TASK-52).
6. **Context is ids, never facts.** The server re-reads the facts through ports.
7. **Profile id and context are stored per turn,** so a pop-out conversation is an ordinary
   conversation, and the Ask screen can show the context it began in.
8. **UI intents** are `ui.select`, `ui.filter`, `ui.highlight`, `ui.navigate`, and group and
   sort where the view declares them. An intent writes nothing and runs in the browser. It
   has an undo on the page itself, so it can be reversed with the panel closed. An intent
   never fills in a form for the operator; it may open one.
9. **Context rule (Q11).** This ADR adopts the confirmed design's rule and supersedes the
   proposal's line "the prompt field shows the context as a removable chip":
   - The context bar is the one place the view is named.
   - The prompt field holds a removable chip only for a selection.
   - "Leave this view out" is in the expanded context bar. The view's tools stay.

   This is the proposal the operator is asked to confirm.
10. **A profile may state one limit in a sentence,** which the panel shows when it applies.
    The plan view's preamble says that the assistant never calls a plan safe to approve.

## Consequences

- A new view gets assistance by exporting data, with no change to the core or the API.
- The tool-count limit needs a real eval (TASK-52) before it is trusted; until then it is a
  budget, not a measured fact.
- Storing profile and context per turn makes an old turn explainable after the page has
  changed.
- Profiles for views not yet drawn come from the cards that build those views.
- Open for the operator: item 9 changes the capabilities proposal's wording. If rejected,
  the prompt field shows the view as a removable chip as the proposal said.
- Open for the operator: item 5's "about 15" is the proposal's number, and the Inbox profile
  as drawn already has 17 tools.

## References

- ADR-0018 (chat client), ADR-0019 (components), ADR-0021 (contracts), ADR-0022
  (registry), ADR-0023 (tool loop), ADR-0024 (display blocks).
- `docs/design/assistant/capabilities.md`: Assist profiles.
- `docs/decisions/task-96-product-ia.md`: round 2 answer 2.
- `docs/design/product/SPEC.md` sections 11.3, 11.5, 11.6, 11.9 and 17 (Q11).
