# Assistant retrieval and answer-quality cases

## Entity-aware search (spec 091)

The assistant searches every knowledge source with the question. A question that names one thing
the estate knows (a VM, a node, a host, a service or a stack) used to rank notes by its common
words, so notes about that thing could miss the top results.

Now the names found in the question get a search of their own:

- The server lists the names it knows: VM and node names from the inventory, and service names
  with their stack and host names from the service catalog when one is configured. No setting;
  the list follows the adapters the deployment configured. The list is read at most once a minute.
- A name matches when it appears in the question as a whole word, ignoring case. The longest name
  wins (`web-1` does not also count `web`); at most three names count; names shorter than three
  characters are ignored; regex characters in a name are matched literally.
- Each source is searched with the question and once with each matched name, in parallel, under
  the same per-source deadline. The rankings are fused with reciprocal rank fusion, and the best
  eight hits are fetched as before. A hit found by several searches is fetched once.
- An entity search whose top hits the question search already ranks in its own top eight adds
  nothing and is not counted again, so sources that ignore the query do not double their hits.
- With no name in the question, or no list, behaviour is unchanged: one search per source.

The system prompt also forbids the assistant to say that no other or no further notes exist. The
sources it is given are a sample of a search, so it says only what they show.

## Golden cases: `mustNotContain`

A golden case (`evals/golden/*.json`, schema in `packages/contracts/src/evals.ts`) may list
`mustNotContain`: phrases the answer text must not contain, ignoring case. Default: none. An
answered case whose text holds one fails with `forbidden-phrase`, and the case table on Settings >
Answer quality names the phrase. The demo set has a case that asks about one demo VM with common
words and forbids "no other note" and similar claims.

## How-to questions: the app's help wiki (spec 096)

The operator docs in `docs/help` are a wiki (ADR-0081), not a retrieval source: Markdown notes with
front matter, `[[wikilinks]]` and an `INDEX.md`, read by the assistant through the `docs_index`,
`docs_search` and `docs_read` tools. A how-to question is looked up with `docs_search` (word overlap,
title and description weighted, question words ignored) or `docs_index`, and the note is read with
`docs_read`; its links lead to related notes. A note that was read is cited as a document named "App
docs", with the app's release version; an index or a search result is navigation and is not cited.
Each note starts with a `Page:` line when it has a page. The answer prompt (rule 12, added when the
tools are offered) asks the assistant to look how-to questions up, cite the note, name that page and,
on a view that offers navigation, offer to go there; it calls navigate only when the operator asked
to go. The demo set has a case for "How do I create a schedule?" that goes through the tools. Turn
the tools off with `IP_APP_DOCS=off` (`docs/deploy.md`). The wiki check (`apps/server/test/wiki-check.test.ts`)
runs in `pnpm check` and fails a broken link, an unlisted note or a page the app does not serve.

## Searching the knowledge sources with the assistant's own query (spec 120)

When the first retrieval misses, the assistant can search again with a query it writes, inside the
tool loop. `knowledge_search` runs the answer path's retrieval (the same sources, per-source
deadlines, entity-name searches, rank fusion and per-source failure handling) and returns ranked
hits (source, item id, title, snippet) and the sources that failed or timed out. `knowledge_fetch`
reads one item through its source port, with the same ten-minute fetch cache. Only knowledge sources
are searched: document sources that are not personal notes (Akashic notes, MCP sources, history,
the engines among them). Live-state sources have their own tools. The tools are on the assist base
set and the agent default set, and are offered only when a knowledge source is configured.

A search is navigation and makes no citable chunk. A fetched item is cited as a document with the
item's own version and update time, so a note found this way keeps provenance `documented`, never
`live`. Source text in results sits inside the untrusted envelope (spec 053 D6). Answer-prompt rule
13 (added when `knowledge_search` is offered) tells the assistant to search with a better query,
fetch the best hits and cite them, and never to say there are no notes on a subject before
searching. The demo set has a case ("How is the rack cabled?") whose first retrieval finds nothing
and whose tool search finds the network note; `no-source-trivia` still abstains.
