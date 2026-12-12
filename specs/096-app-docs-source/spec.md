# Feature spec: The assistant answers how-to questions from the app's own docs

**Task:** TASK-123 · **Spec:** 096 · **ADR:** 0081 · **Created:** 2026-12-12
**Status:** ready to build on the recommended option; the operator's pick is open on a decision card
("Bundled docs source, on by default" recommended; alternatives: a tool, or the source off by default).

## Why

Operator idea, live test 5: the app's page docs, tools and how-to guides should be context for the
assistant, so "how can I do X" gets a cited answer. In the same session "how do I create a schedule"
got no answer and no tool call. The assistant reads the operator's knowledge sources and live state;
neither holds the app's documentation.

## What changes

### D1. ADR-0081: a bundled app-docs context source

- New `docs/adr/0081-bundled-app-docs-source.md`, status Proposed until the operator answers the card
  (flip to Accepted on his pick; if he picks another option, the orchestrator amends it).
- Decision: the app ships its operator guides in the image and serves them through a context source
  adapter (ADR-0011 port, `ContextSourcePort`), named `app-docs`. On by default; `IP_APP_DOCS=off`
  turns it off. Documents, not live: `kind: "document"`, `versionBasis: "exact"`, version = the app's
  release version (the image's version string, or the package version in dev).
- Why a source and not a tool: it works with tool calling off, cites as documents (ADR-0050
  provenance `documented`), and matches the running version because the files ship with it.

### D2. What counts as app docs

- New folder `docs/help/`: one how-to page per app page or feature the operator uses, written for the
  operator (not for deployers): Inbox, Estate tree and entity pages (VM tabs), Plans (propose,
  approve, apply), Schedules and agents (create a schedule, digest), Timeline, Backups and restore
  drills, Incidents, Secrets, Settings (host access, answer quality), the assistant panel and command
  bar. Each page has front matter: `title`, `page` (the app path, a pattern from
  `APP_PAGE_PATTERNS` when spec 095 is on the branch), and short task sections ("Create a schedule",
  ...) that name the controls as the UI labels them. Write them from the real web routes and
  components, not from memory; no site data.
- The deployer docs in `docs/*.md` (adapter configuration) are not part of `app-docs`: they describe
  env vars the operator of the running app cannot change from the UI. `docs/adr`, `docs/design` and
  `docs/wiki` are excluded.
- Operation descriptions are not duplicated into docs; the capabilities source (spec 094) already
  covers them on tool turns.

### D3. The adapter

- New package `packages/source-app-docs`: reads `docs/help/*.md` from a directory given at start
  (the image copies `docs/help` to a fixed path; dev reads the repo folder). Parses front matter,
  splits each page into items by `##` section (item id `<page-file>#<section-slug>`), title
  `<page title>: <section>`, ref locator the file and section, url null, `updatedAt` = build time
  (or the file mtime in dev).
- Search: simple in-memory ranking (term overlap over title and body, title weighted), deterministic,
  no network. Fetch returns the section text plus a first line `Page: <page path>`.
- A fake is not needed: the adapter is pure and tests run it over a fixture folder.
- Server wiring: added to the source set unless `IP_APP_DOCS=off`; `docs/deploy.md` documents the
  setting; the Dockerfile copies `docs/help` into the image.

### D4. Answers name the page and can offer to go there

- An answer-prompt rule when an `app-docs` source is among the supplied sources: for a how-to answer
  that cites it, name the page (from its `Page:` line) and, when navigation is offered on the turn,
  offer to go there. The model calls navigate itself only if the operator asked to go.
- The citation chip and hover show the source label "App docs" and the version, like any document.

### D5. Eval

- `evals/golden/demo.json` gains a case: "How do I create a schedule?", `expect: answer`, `mustCite`
  the schedules help page item, `mustContain` the page name. `pnpm eval:demo` stays within its
  thresholds (the demo stack has app-docs on by default).

## Acceptance (from the card)

1. A how-to question about a page or feature of the app gets an answer that cites the app's docs.
2. The docs the assistant reads ship with the release, so an answer matches the running version.
3. A how-to answer names the page where the task is done and can offer to go there.
4. An eval case covers the live question: how do I create a schedule.
