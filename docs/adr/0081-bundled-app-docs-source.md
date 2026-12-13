---

number: 0081
title: Bundled app docs as a wiki the assistant reads through tools
date: 2026-12-13
status: Accepted
tags: [architecture, assistant, wiki, docs, tools]
---

# ADR-0081: Bundled app docs as a wiki the assistant reads through tools

## Context

The operator tested the assistant live (card TASK-123) and asked how to create a schedule. The
assistant gave no answer and made no tool call. It reads the operator's knowledge sources and the
live state of the estate. Neither holds documentation of the app itself, so a how-to question about
a page or feature has nothing to cite.

The first design of this decision (this ADR, before 2026-12-13) shipped flat guides as a passive
context source. The operator answered on the docs-source card on 2026-12-13: "The bundled docs as a
KB source make sense but only if we can structure them as easy to navigate obsidian-style wiki
articles with frontmatter and easily navigable indexes similar to how the pdlc grounding wiki works.
Then, a tool to read from that style of wiki KB would be used." This ADR records that decision. It
was unmerged, so it is rewritten in place.

## Decision

1. **The app ships its operator docs as a wiki.** Markdown notes with front matter, `[[wikilinks]]`
   between notes, and an `INDEX.md` that groups every note under headings. This is the format of the
   pdlc grounding wiki. The notes are `docs/help/*.md`; the deployer docs in `docs/*.md`, `docs/adr`,
   `docs/design` and `docs/wiki` are not part of it.
2. **A note has a fixed front matter:** `name` (the file name), `title`, `description` (one line:
   when to read it), `kind` (`page`, `task`, `concept` or `overview`), `page` (the app path where it
   is done, a pattern the web app serves; null for concepts and the overview) and `related`. A
   `page` note describes one app page and links to its tasks. A check over the real folder keeps the
   wiki valid: every note is in the index, every link resolves, no orphans.
3. **The assistant reads the wiki through read tools, not as a passive source.** `docs_index`,
   `docs_search` and `docs_read` are `read` operations in every page's base tool set, offered when a
   wiki is configured. The model looks a how-to question up, reads the note, follows its links, cites
   the note and names the page where the task is done. The passive `app-docs` context source of the
   first design is removed.
4. **A wiki port and a folder adapter.** `WikiPort` in the core (`describe`, `index`, `search`,
   `read`), and `packages/wiki-folder` reading a folder of this format. Other wikis of the same
   format (a grounding wiki, a homelab wiki) can be added by configuration later; the tools take a
   `wiki` name that defaults to `app-docs`. Only the bundled wiki is wired now.
5. **A tool result can cite as a document.** An operation may declare an `evidence.document`, and
   the tool loop then builds a `document` chunk (ADR-0050 provenance `documented`) with the app's
   release version, instead of a `live` one. `docs_read` is citable; `docs_index` and `docs_search`
   are navigation only. The citation shows "App docs" and the version.
6. **On by default.** `IP_APP_DOCS=off` turns the tools off. The version is the image's release
   version, or the package version in development.

## Consequences

- A how-to question gets a cited answer that matches the running release, and the wiki is easy to
  navigate for the assistant and for a person reading `docs/help` in a file viewer.
- It needs tool calling on (production has it on since 2026-12-12). With tool calling off, how-to
  questions are not answered from the docs. The passive source worked without tools; that was the
  price of the operator's choice.
- The docs are product text kept next to the code. A change to a page's controls is not done until
  its note is updated, and the wiki check fails a broken link or an unlisted note.
- A model that does not call the tools gets no docs. The answer prompt tells it to look how-to
  questions up and not to answer them from memory.
- Documented-provenance tool chunks are now a general mechanism; other operations can use it.

## References

- ADR-0005 (ports and adapters), ADR-0015 (context-source port), ADR-0022 (operations), ADR-0050
  (provenance); spec 096 (TASK-123).
