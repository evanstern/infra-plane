# Feature spec: The assistant answers how-to questions from the app's own docs wiki

**Task:** TASK-123 · **Spec:** 096 · **ADR:** 0081 · **Created:** 2026-12-12 · **Revised:** 2026-12-13
**Status:** ready to build. Revision 2 follows the operator's answer on the docs-source card
(2026-12-13): "The bundled docs as a KB source make sense but only if we can structure them as easy
to navigate obsidian-style wiki articles with frontmatter and easily navigable indexes similar to how
the pdlc grounding wiki works. Then, a tool to read from that style of wiki KB would be used."

## Why

Operator idea, live test 5: the app's page docs, tools and how-to guides should be context for the
assistant, so "how can I do X" gets a cited answer. In the same session "how do I create a schedule"
got no answer and no tool call. Revision 1 built a passive retrieval source over flat guides. The
operator wants the guides as a navigable wiki, read by the assistant through tools.

## What changes

### D1. ADR-0081 rewritten (still unmerged, so rewritten in place) and Accepted

- Decision: the app ships its operator docs as a **wiki**: Markdown notes with front matter,
  `[[wikilinks]]` between notes, and an `INDEX.md` that groups every note under headings (the format of
  the pdlc grounding wiki). The assistant reads it through **read tools**, not as a passive source.
- A **wiki port** in core with a **folder adapter**, so other wikis of the same format (a grounding
  wiki, a homelab wiki) can be added later by configuration. Only the bundled `app-docs` wiki is wired
  now; a follow-up card adds configured wikis (`IP_WIKIS`).
- Tool results from these reads cite as **documents** (ADR-0050 provenance `documented`) with the
  app's release version, not as live observations.
- Status Accepted, citing the operator's words above. Consequences: needs tool calling on (prod has
  it on since 2026-12-12); with tool calling off, how-to questions are not answered from the docs.

### D2. `docs/help/` becomes a wiki

- `docs/help/INDEX.md`: starts with "Start at [[overview]]", then headings (Pages, Tasks, Concepts),
  each a list of `[[note-name]] — <one line>` entries. Every note appears exactly once.
- Notes `docs/help/<name>.md` (file name = note name, kebab-case). Front matter, all required:
  - `name` (= file name), `title`, `description` (one line: when to read it),
  - `kind`: `page` | `task` | `concept` | `overview`,
  - `page`: the app path where it is done, a pattern in `APP_PAGE_PATTERNS` (`null` for concepts and
    the overview),
  - `related`: list of note names (may be empty).
- Restructure the 11 existing guides: one `page` note per app page (what is on it, which tasks it has,
  linking to them), a `task` note for each task with more than one step ("create-a-schedule",
  "approve-a-plan", "run-a-restore-drill", ...), `concept` notes for shared ideas (plans and approval,
  citations and sources, effect classes as the operator sees them, schedules vs agents), and an
  `overview` note. Bodies link with `[[name]]` or `[[name#Section]]` wherever another note is
  mentioned. Labels quote the real UI (read apps/web routes and components). No site data.
- A wiki check (test over the real folder, runs in `pnpm check`): front matter complete and valid,
  `name` matches the file, every note is in INDEX and every INDEX entry exists, every `[[link]]` and
  `related` entry resolves (sections too), every `page` matches `APP_PAGE_PATTERNS`, no orphans.

### D3. The wiki port and folder adapter

- Core port `WikiPort` (packages/core/src/ports/wiki.ts): `describe()` → `{ name, label, version }`;
  `index()` → the INDEX as sections of `{ name, title, description, kind }`; `search(query, limit)` →
  ranked `{ name, title, description, section?, snippet }`; `read(name, section?)` →
  `{ name, title, description, kind, page, related, text, links: [{ name, title }] }` (links =
  outgoing wikilinks, resolved, deduped). Unknown note or section → a typed not-found, never a throw
  across the port. zod schemas for the shapes.
- Adapter package `packages/wiki-folder` (rename `packages/source-app-docs`; drop its
  `ContextSourcePort` code): loads a folder once at start, parses front matter and links, validates
  (the D2 rules) and exposes `validate()` problems; deterministic in-memory search (term overlap over
  title, description and body, title and description weighted, keep the stop-word list). A malformed
  wiki at start: the server logs the problems and still serves the valid notes.
- A fake is not needed: tests run the adapter over fixture folders and over `docs/help`.

### D4. Read tools

- Three `read`-effect operations in the assist base tool set (every page offers them), offered when a
  wiki is configured: `docs_index` (input `wiki?`), `docs_search` (`query`, `wiki?`, `limit?`),
  `docs_read` (`note`, `section?`, `wiki?`). `wiki` defaults to `app-docs`; the description of each
  tool names the configured wikis. Agents (MCP) may use them too.
- An operation declares that its result is a **document** citation: extend `OperationEvidence` with an
  optional `document(input, result)` → `{ source, itemId, title, version, updatedAt, locator }`. The
  tool loop builds that chunk with `kind: "document"` (source `app-docs`, item id `<note>` or
  `<note>#<section>`, version = app version) instead of a `live` one. `docs_index` and `docs_search`
  are not citable (navigation only); `docs_read` is. This also serves TASK-149's documented-provenance
  tool chunks.
- Citation chip and hover show "App docs" and the version, like any document.

### D5. Prompt and passive source

- Remove the passive `app-docs` context source from the retrieval set (and its prompt rule).
- Answer-prompt rule 12 when the docs tools are offered: for a question about how to use the app, look
  it up with `docs_search` or `docs_index`, `docs_read` the note, follow its links when the first note
  is not enough, cite the note, name the page where it is done, and offer to go there when navigation
  is offered. Do not answer how-to questions from memory.
- `IP_APP_DOCS` (on|off, default on) now turns the tools off; `IP_APP_DOCS_DIR` and `IP_APP_VERSION`
  stay. `docs/deploy.md` and `docs/qa-retrieval.md` updated.

### D6. Eval

- The demo LLM's tool step: a how-to question ("how do I ...") calls `docs_search`, then
  `docs_read` on the top hit, then answers citing it and naming its page. The demo eval case
  `how-to-create-schedule` passes through this tool path (`mustCite` the create-a-schedule note,
  `mustContain` the page name). If the demo eval runs with tool calling off, turn it on for the demo
  stack. `pnpm eval:demo` within its thresholds; no-source-trivia still abstains.

## Acceptance (from the card)

1. A how-to question about a page or feature of the app gets an answer that cites the app's docs.
2. The docs the assistant reads ship with the release, so an answer matches the running version.
3. A how-to answer names the page where the task is done and can offer to go there.
4. An eval case covers the live question: how do I create a schedule.
