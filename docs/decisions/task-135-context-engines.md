---

task: TASK-135
title: Context engines in the Estate — an Estate group, with Try a search and Documented by
date: 2026-12-12
status: Decided
decided-by: operator
---

# Context engines in the Estate: a group in the tree, one entity page per engine

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
the pdlc design-rounds convention of `docs/decisions/<task>-<topic>.md`. The one architecture
change it leads to, new optional calls on the context-source port, needs an ADR of its own (see
"What the build inherits").

## Decision

From design round 1 ([brief](../design/context-engines/round-1/BRIEF.md),
[report](../design/context-engines/round-1/REPORT.md),
[overview](../design/context-engines/round-1/index.html)) the operator chose **A, engines as an
Estate group**, with two things taken from **B, the knowledge lens** (2026-12-12).

- **A is the structure.** A tree group **Context engines** sits under the realm, beside the
  shares, with one row per engine and its top flag. `/estate/engines` is the list of every engine.
  Each engine is an entity page in the standard frame, with the tabs Overview, Corpus, Retrieval,
  Health, Changes and Settings.
- **From B: Try a search.** A card at the top of the engine's Overview tab runs one query against
  that engine alone and shows its ranked hits. In A's mock-up it sat under Corpus, which is the
  wrong place for an engine that reports no corpus.
- **From B: Documented by.** The coverage matrix's Documented column gets a drill-down: services
  against engines, with the count of documents each engine holds about each service.

This reopens one line of the TASK-96 decision, which placed "sources and engines" in Settings and
gave them no screen of their own. The rest of that record stands.

## The four calls the operator approved

The A mock-up decided four things the brief did not. The operator approved each (2026-12-12).

| #   | Call                                                                                                                                                                                   | What it changes                                                                                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | An engine's Settings tab shows its endpoint URL                                                                                                                                        | Spec 071 decision D8, which hid the URL on Settings > Sources. A value cannot be edited in app without being shown. The token stays a name |
| 2   | Add engine has no token field. The form offers a picker of secret reference names                                                                                                      | A token never enters a form, a plan or the assistant's reach. The secret itself is created where secrets are managed                       |
| 3   | Remove switches an engine off in the in-app configuration layer. It never deletes a file entry. An engine configured in the environment (Akashic) can only be switched off             | The file and the environment stay the baseline (ADR-0043). Answers that cited a removed engine keep their citations, shown as gone         |
| 4   | An unreachable engine raises an Inbox item and takes the tree flag. Its page keeps showing what infra-plane's own records hold, and marks what only the engine could report as unknown | A new inbox item kind. A missing engine is never silent                                                                                    |

## Standing rules the operator set for the round

These held in every option and bind the build.

- **Capabilities drive the page.** A section shows only when the engine's adapter reports that it
  can fill it. Nothing assumes Akashic's features.
- **Several adapters, several instances.** Two instances of one adapter are two engines. Adding
  an engine is configuration.
- **Configuration is editable in app, layered over files and the environment.** Every value shows
  where it comes from. Secrets appear only as a reference name, never a value. The brief names
  this rule by its first card id, TASK-113. That card was renumbered on the board: it is TASK-125
  (done), and the rule is ADR-0043.
- **Every write is a plan** (ADR-0009). Reload, resync, add, remove, a setting, a secret
  reference and a captured item each open a plan page. Nothing writes on click.

## Rejected directions

- **B, engines as a knowledge lens of the Estate.** Not chosen as the structure. It has no list
  of engines "in the Estate list", which is what the operator asked for: an engine is found
  through a view switch on the Estate page. Engines are not entities in it, so they get no tree
  flag, no fixed Changes tab and no narrow tab menu, and the report page is a new page type to
  build and keep consistent (Akashic's page is well over 3,000 px on a phone). A second matrix
  does not earn its place with four engines. Do not add a Knowledge view beside Coverage. Its two
  best parts are kept: Try a search and Documented by.
- **C, engines on the workload, knowledge on the service.** Not chosen. It breaks the eight-tab
  cap on its first page (Engine is a service's ninth concern) and needs tabs within tabs. It
  gives one concept two page shapes: a tab on a service for Akashic, an entity page for an engine
  hosted elsewhere. It has no list of all engines. It assumes one engine is one service. Do not
  add an Engine tab to service pages. Its one strength, that Akashic the workload and Akashic the
  engine are one click apart, is kept in A by a link each way.

## Orchestrator's calls (the operator may overrule in review)

Made while writing the spec against the pick. Each is tagged (Spec) there.

1. **The Corpus tab appears only when the adapter reports a corpus.** The mock-up drew the tab on
   a thin engine with "not reported" and a sample search. With Try a search on the Overview, the
   tab would hold nothing, and the product spec's rule is that a tab appears only when the entity
   has something to show. The Overview says in one line that the engine does not report its
   corpus.
2. **Documented by is a section of the Hygiene report**, not a new view or report. The Documented
   column heading opens it. A cell still opens the service's Docs tab, as every matrix cell opens
   a tab. A's hover card on the cell is not built.
3. **Settings > Sources is retired.** It is a section of the Settings page, not an address of
   its own. One line that links to `/estate/engines` takes its place.
4. **The unreachable-engine inbox item ranks "This week".** Answers go on without the engine and
   say so on their Sources line.
5. **The engine-to-workload link ships as a setting first** ("Runs on", a stack or service
   picked in the engine's Settings). It becomes a typed dependency when the dependency map
   (TASK-47) is done.

## Consequences

- "Estate" now means the things that run and the things the estate depends on for knowledge. An
  engine hosted outside the estate (Open Brain) gets a row in the Estate tree. Shares set the
  precedent, and the group is labelled.
- Akashic appears twice: as a stack under its VM and as an engine in the group. The two pages
  link to each other. A flag about one thing can show in two places.
- Health is split, and the operator must learn it: an engine's Health tab is reachability and
  engine-side numbers; its stack's Health tab is containers and checks.
- The first slice needs no port change: the group and list, the Overview with the capabilities
  table and Try a search, Retrieval from infra-plane's own per-answer records, and links from the
  Sources line. It replaces Settings > Sources with something useful for every engine, thin or
  rich.
- Corpus, freshness, reload, engine metrics and capture need new optional calls on the
  context-source port, each reported through `capabilities()`. That changes the port contract,
  so a new ADR supersedes ADR-0015 before any of them is built.
- Spec 071's D8 no longer holds for the URL. The card that builds engine Settings says so in its
  own spec.
- An engine's Settings shows a URL to every signed-in operator. With one operator this changes
  nothing; it is a question for the policy engine (TASK-71) when there are more.

## What the build inherits

- The product design spec, `docs/design/product/SPEC.md`, section 7.4 and the places it touches,
  written against this record.
- The build cards, in order, in `docs/design/context-engines/CARDS.md`.
- The mock-up of the pick is `docs/design/context-engines/round-1/option-a.html`. It is the pick
  as drawn before the two additions from B: read it with section 7.4, which wins where they
  differ.
