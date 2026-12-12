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

## How-to questions: the app's own guides (spec 096)

The `app-docs` source (ADR-0081) holds the operator guides in `docs/help`, one item per `##` section,
with the app's release version as its version. A how-to question about a page or feature finds the
matching section by word overlap, with the title weighted, and cites it as "App docs". Each item
starts with a `Page:` line. When an answer cites one, the system prompt asks the assistant to name
that page and, on a view that offers navigation, to offer to go there; it calls navigate only when
the operator asked to go. The demo set has a case for "How do I create a schedule?". Turn the
source off with `IP_APP_DOCS=off` (`docs/deploy.md`).
