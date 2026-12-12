---

number: 0081
title: A bundled app-docs context source
date: 2026-12-12
status: Proposed
tags: [architecture, assistant, context-source, docs]
---

# ADR-0081: A bundled app-docs context source

## Context

The operator tested the assistant live (card TASK-123) and asked how to create a schedule. The
assistant gave no answer and made no tool call. It reads the operator's knowledge sources and the
live state of the estate. Neither holds documentation of the app itself, so a how-to question about
a page or feature has nothing to cite.

The operator's idea: the app's page docs, tools and how-to guides should be context for the
assistant.

## Decision

1. **The app ships its operator guides in the image** and serves them through a context-source
   adapter (ADR-0015, `ContextSourcePort`) named `app-docs`.
2. **The guides are `docs/help/*.md`.** One page per app page or feature the operator uses, written
   for the operator, with front matter (`title`, `page`) and one `##` section per task. The deployer
   docs in `docs/*.md` are not part of it: they describe settings the operator cannot change from the
   UI. `docs/adr`, `docs/design` and `docs/wiki` are excluded.
3. **The source is on by default.** `IP_APP_DOCS=off` turns it off.
4. **It holds documents, not live state:** `kind: "document"`, `versionBasis: "exact"`. Its version is
   the app's release version (the image's version string, or the package version in development).
5. **An item is a `##` section.** Its id is `<page-file>#<section-slug>`. Fetch returns the section
   text with a first line `Page: <page path>`, so an answer can name the page where the task is done.
6. **Why a source and not a tool:** a source works with tool calling off, cites as a document (ADR-0050
   provenance `documented`), and matches the running version because the files ship with it.
7. **Operation descriptions are not duplicated** into the guides. The capabilities source already
   covers them on tool turns.

## Consequences

- A how-to question gets a cited answer that matches the running release.
- The guides are product text kept next to the code. A change to a page's controls is not done until
  its guide is updated.
- One more source in the default set. It is pure and in memory, so it adds no network call and no
  failure mode, and the operator can turn it off.
- An alternative the operator may prefer: a tool the model calls, or a source that is off by default.
  Either would supersede decisions 3 and 6 here.

## References

- ADR-0005 (ports and adapters), ADR-0015 (context-source port), ADR-0050 (provenance); spec 096
  (TASK-123).
