# MCP sources: a second context engine

infra-plane can search any server that speaks the MCP `search` and `fetch` tool convention, next to
Akashic and the other sources. You add one by writing an entry in a file. There is no code to
write. Each source you add is a **context engine**: it has a row in the Estate under Context engines
(`/estate/engines`), shows in the Sources line of an answer, and its documents are cited and
checked like any other. The design is `specs/071-second-context-engine/`.

A source can be marked **personal**: your own notes or memory. `personal` is a label only. Every
configured source is searched for every question, by people and agents alike, so a personal source
is too. To keep your notes out of answers, leave the source out of the file.

## What the server must offer

Two MCP tools over Streamable HTTP with a bearer token:

- `search(query)` returns text that is JSON: `{ "results": [{ "id": "...", "title": "...", "url": "..." }] }`.
- `fetch(id)` returns text that is JSON: `{ "id": "...", "title": "...", "text": "...", "url": "...", "metadata": { "updated_at": "..." } }`.

`metadata.updated_at` is optional. When the server gives it, it is the version of the document, and
a citation goes stale when it changes. Without it, the version is a hash of the text. Either way
versions are "as indexed": they follow the server's own indexing, not the moment of the edit.
A `fetch` for an id that no longer exists must answer with a "not found" error, so a citation of
it reads as gone.

infra-plane keeps no copy of your documents. The server does the searching. Text that is fetched
is cut to a fixed length and reaches the model only as quoted source text, never as an
instruction.

## Turn it on

Set `IP_MCP_SOURCES_FILE` in `deploy/.env` to the path of a JSON file, mounted read-only into the
server container (see `docs/deploy.md` for the full variable table). Unset, there are no MCP
sources.

The file is a list with at least one entry. Every key below is checked at start-up; an unknown key,
a bad value or a repeated name refuses start-up and the message names the file, the entry and the
key.

```json
[
  {
    "name": "notes",
    "url": "https://notes.example.internal/mcp",
    "tokenEnv": "IP_NOTES_TOKEN",
    "kind": "document",
    "personal": true,
    "maxResults": 8,
    "timeoutMs": 3000
  }
]
```

| Key          | Required | Meaning                                                                                                                                                                                                                                                                                                                                    |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`       | yes      | Shown in the Sources line and as the engine's name in the Estate, and its address (`/estate/engines/<name>`). Letters, digits, `_`, `.`, `-`. Not one of the built-in names (`akashic`, `docs`, `hypervisor`, `backups`, `runtime`, `health`, `alerts`, `storage`, `history`), and not `new`, which is the address of the Add engine form. |
| `url`        | yes      | The server's MCP endpoint, `http` or `https`. Use `https` for anything but a local test.                                                                                                                                                                                                                                                   |
| `tokenEnv`   | yes      | The **name** of the environment variable that holds the bearer token. Never the token itself.                                                                                                                                                                                                                                              |
| `kind`       | yes      | `document`. The only kind today.                                                                                                                                                                                                                                                                                                           |
| `personal`   | yes      | `true`: a label, shown as a "personal" tag on the engine's row and page and as `(personal)` on the Sources line. It changes no search behaviour.                                                                                                                                                                                           |
| `maxResults` | no       | Hits kept from one search, 1 to 50. Default 10.                                                                                                                                                                                                                                                                                            |
| `timeoutMs`  | no       | Own limit for one call, 100 to 60000 ms. The server-wide source deadline (`IP_SOURCE_DEADLINE_MS`) still applies if it is sooner.                                                                                                                                                                                                          |

### The token and its `_FILE` twin

The token is read from the variable named in `tokenEnv`. Like the other secrets, it also has a
`_FILE` form: for `tokenEnv` `IP_NOTES_TOKEN`, set `IP_NOTES_TOKEN_FILE=/run/infra-plane/secrets/notes_token`
and put the token in that file. A trailing newline is ignored. Set one form, never both. A
variable that is unset (and has no `_FILE` twin) refuses start-up and names the variable. Prefer
the `_FILE` form, and never write a token in the sources file or in this repository.

## Personal sources

- `personal` is a label. A configured source is searched for every question, like Akashic. There is
  no switch, no per-question choice and no record of one.
- Agents see it too. A question from an agent key, an agent run, a schedule, the weekly digest or an
  evaluation run searches every configured source, personal or not. Anyone who can ask a question can
  get your notes quoted in an answer.
- The Sources line of an answer marks a personal source, for example `notes (personal)`, and the
  engine's row and page carry a "personal" tag.
- To keep a source out of answers, leave it out of the file (or remove its entry and restart).
- Evaluation runs (Settings > Answer quality) search the configured sources like any question. The
  demo set has one case that cites the demo notes. A golden set of your own is yours to write.

## Context engines in the Estate

Settings > Sources is retired. When at least one engine is configured, Settings shows one line,
"Context engines are now in the Estate.", with a link to `/estate/engines`. The tree has a
**Context engines** group under the realm, one row per engine, and `/estate/engines` lists them:
the name (with a "personal" tag), the adapter (`akashic` or `source-mcp`), the state, the latency
of the last search, how versions are reported (exact, as indexed, unknown), the citations of the
last 7 days and what needs you. Two entries of this file are two engines. infra-plane's own
built-in sources get no row.

The **state** comes from infra-plane's own search calls, recorded as `engine-call` records (a
ring of 500 per engine, read over 8 days): `not searched yet` before the first search,
`unreachable` when the last 3 searches all failed or timed out, `slow` when the median of the last
10 searches is over half of the search deadline, else `reachable`. The record keeps the engine's
name, the call, its outcome and timing and a short error code. It never holds the URL, the token,
a header or the text of an error, and no screen or API response behind the engine pages does
either. To change an engine, edit the file and restart.

Open an engine to see its facts and a table of what its adapter reports through
`capabilities()` (search, fetch, versions). An engine's name on an answer's Sources line links to
its page; an engine that was routed but did not answer is named under "Not searched" with its
reason.

**Try a search** is the first card of an engine's Overview: type a query and the engine's own
search answers it, and only that engine's. The hits are shown in the engine's own order (rank,
title, id and snippet; the version shows once a hit is fetched), with the time taken. Fetch on a
hit shows its title, version, update time, a link to the original when there is one, and its text
cut to the length an answer quotes, as plain quoted text. A timeout or a refused connection reads
as such with the time taken. Any signed-in operator may use it, on any engine, personal or not.
Each search and fetch is one audit entry (a read: engine, query or id, outcome, time) and counts
as an engine call for the engine's state; it is never stored as an answer, a conversation or a
citation. The assistant on an engine's page has the same two reads as the tools `search_engine`
and `fetch_engine_item`; with an engine configured, an agent key sees them too, under the same
tool-set rules as the other read tools.

**Retrieval** is the engine page's second tab: whether the engine earns its place, counted by
infra-plane from its own answer and engine-call records, so it reads the same for Akashic, a thin
MCP engine and an unreachable one (no call is made of the engine to draw it). Over 7 days it shows
the share of answers that cite the engine, its citations, how many of them were last checked stale
or gone, answers it timed out for, and its search latency (the same median and p95 as the
Overview); a 14-day chart of citations per day (days in `IP_TIMEZONE`, with a table of the same
numbers); the ten most cited documents (title, newest version cited, count, newest freshness check,
a link to the newest answer); the evaluation results of the golden cases that expect the engine (a
case whose `mustCite` has an entry `<engine>:<item>`, from the latest finished run of each set in
`IP_EVAL_SETS`; none: an empty state); and up to 20 answers where the engine was routed and not
cited, with the reason (no hit, not in time, failed, or not searched because it was unreachable) and
a link to the answer. It shows titles, versions, counts and your own questions, never document
text. Stale and gone come from freshness checks, which are made when an answer's citations are
opened; the newest result per citation is stored on the answer record from then on, so those two
figures count from the date the tab states and nothing is back-filled.

## Check that it works

1. Restart the server. A problem in the file stops start-up with a message that names
   `IP_MCP_SOURCES_FILE`, the entry and the key.
2. Open the Estate and find your source under Context engines (`/estate/engines`). Its state
   reads "not searched yet".
3. Ask a question that your server holds the answer to. The Sources line shows the source
   (marked personal when it is), and the answer cites its documents.
4. Back on the engine's page, the last search reads "answered" with a time and the state reads
   "reachable". After three failed searches in a row it reads "unreachable": the server refused
   the token, was unreachable or answered something other than the convention, or missed its
   deadline.

## Guide for an AI-assisted setup

Give the assistant this page and `docs/deploy.md`, and tell it the endpoint of your server and
whether it holds your own material. It should:

1. Write the entry in the sources file: a `name`, the `url`, a `tokenEnv` name, `"kind":
   "document"` and `personal`. Set `personal` to `true` for anything that is only yours, as a label, and tell the operator that agents and every question will search it: if that is not wanted, the source stays out of the file.
2. Ask you to create a token for the server with read-only access to search and fetch, and to put
   it in the secrets directory as a file. It must not ask you to paste the token into the chat.
3. Set `IP_MCP_SOURCES_FILE`, and `<tokenEnv>_FILE` to the secret file's path, in `deploy/.env`,
   and mount the sources file read-only into the server container.
4. Restart and run the check above.

## Demo

`IP_FAKE_SOURCE=true` adds a fake personal source named `notes`, served by an in-process MCP server
with three demo notes (a warm-up note for `demo-web`, a maintenance window for `demo-db`, and a spare
disk for `node-b`). It needs no file and no token. On the demo, ask "Where is my spare disk kept?":
the answer cites `notes`, and the Sources line reads `notes (personal)`. The name `notes` is then taken, so a file entry may not use it.
Not allowed when `NODE_ENV=production`.

## When an engine is unreachable or slow (spec 085)

An engine is **unreachable** after `IP_ENGINE_UNREACHABLE_AFTER` failed searches in a row (default 3)
and **slow** when the median of its last 10 searches is over `IP_ENGINE_SLOW_FRACTION` of its deadline
(default 0.5). An unreachable engine raises one Inbox item (`engine.unreachable`, This week) that
closes itself on the next search that answers. Its page shows a banner with **Test the connection**,
reads its capabilities as unknown (with the last known value), and gets a Health tab (24-hour
reachability strip from the recorded calls) and a Changes tab (became unreachable, answering again,
became slow, no longer slow; also on the Timeline).
