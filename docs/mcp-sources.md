# MCP sources: a second context engine

infra-plane can search any server that speaks the MCP `search` and `fetch` tool convention, next to
Akashic and the other sources. You add one by writing an entry in a file. There is no code to
write. Each source you add shows in the Sources line of an answer, and its documents are cited and
checked like any other. The design is `specs/071-second-context-engine/`.

A source can be marked **personal**: your own notes or memory. A personal source is searched only
when you switch on **Personal sources** for a question. It is off by default.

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

| Key          | Required | Meaning                                                                                                                                                                                                     |
| ------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`       | yes      | Shown in the Sources line and in Settings. Letters, digits, `_`, `.`, `-`. Not one of the built-in names (`akashic`, `docs`, `hypervisor`, `backups`, `runtime`, `health`, `alerts`, `storage`, `history`). |
| `url`        | yes      | The server's MCP endpoint, `http` or `https`. Use `https` for anything but a local test.                                                                                                                    |
| `tokenEnv`   | yes      | The **name** of the environment variable that holds the bearer token. Never the token itself.                                                                                                               |
| `kind`       | yes      | `document`. The only kind today.                                                                                                                                                                            |
| `personal`   | yes      | `true`: searched only when you opt in for a question. `false`: searched for every question, like Akashic.                                                                                                   |
| `maxResults` | no       | Hits kept from one search, 1 to 50. Default 10.                                                                                                                                                             |
| `timeoutMs`  | no       | Own limit for one call, 100 to 60000 ms. The server-wide source deadline (`IP_SOURCE_DEADLINE_MS`) still applies if it is sooner.                                                                           |

### The token and its `_FILE` twin

The token is read from the variable named in `tokenEnv`. Like the other secrets, it also has a
`_FILE` form: for `tokenEnv` `IP_NOTES_TOKEN`, set `IP_NOTES_TOKEN_FILE=/run/infra-plane/secrets/notes_token`
and put the token in that file. A trailing newline is ignored. Set one form, never both. A
variable that is unset (and has no `_FILE` twin) refuses start-up and names the variable. Prefer
the `_FILE` form, and never write a token in the sources file or in this repository.

## Personal sources

- A personal source is searched only for a question you ask while **Personal sources** is on. The
  switch is in the Ask composer and in the assistant panel composer, and it appears only when at
  least one personal source is configured.
- It is off for a new conversation. Once you ask a question in a conversation, the choice is kept
  for that conversation while you stay in this browser session.
- The answer records which personal sources you switched on, and its Sources line marks them, for
  example `notes (personal)`.
- Only a signed-in operator can switch it on. A request from an agent key that sends the flag is
  answered without personal sources.
- Agent runs, schedules and the weekly digest never search personal sources. They do not send the
  flag, and the core drops it for anything that is not an operator session.
- Evaluation runs (Settings > Answer quality) ask without personal sources, unless a case in the
  golden set declares `"personalSources": true`. The demo set has one such case, which proves the opt-in,
  and a twin without it, which proves the source is not searched. A golden set of your own is yours to write.

## Settings > Sources

Settings > Sources lists the sources added through the file, read-only: the name, the kind, whether
it is personal, the version basis and the outcome of the last search (answered, failed, did not
respond in time, or not searched yet). The URL and the token are never shown. To change a source,
edit the file and restart.

## Check that it works

1. Restart the server. A problem in the file stops start-up with a message that names
   `IP_MCP_SOURCES_FILE`, the entry and the key.
2. Open Settings > Sources. Your source is listed with "Not searched yet".
3. Ask a question that your server holds the answer to. For a personal source, switch on
   **Personal sources** first. The Sources line shows the source (marked personal when opted in), and
   the answer cites its documents.
4. Ask the same question with the switch off. The source is not in the Sources line.
5. Back in Settings > Sources, the last search reads "Answered" with a time. "Failed" means the
   server refused the token, was unreachable or answered something other than the convention.
   "Did not respond in time" means it missed its deadline.

## Guide for an AI-assisted setup

Give the assistant this page and `docs/deploy.md`, and tell it the endpoint of your server and
whether it holds your own material. It should:

1. Write the entry in the sources file: a `name`, the `url`, a `tokenEnv` name, `"kind":
   "document"` and `personal`. Set `personal` to `true` for anything that is only yours.
2. Ask you to create a token for the server with read-only access to search and fetch, and to put
   it in the secrets directory as a file. It must not ask you to paste the token into the chat.
3. Set `IP_MCP_SOURCES_FILE`, and `<tokenEnv>_FILE` to the secret file's path, in `deploy/.env`,
   and mount the sources file read-only into the server container.
4. Restart and run the check above.

## Demo

`IP_FAKE_SOURCE=true` adds a fake personal source named `notes`, served by an in-process MCP server
with three demo notes (a warm-up note for `demo-web`, a maintenance window for `demo-db`, and a spare
disk for `node-b`). It needs no file and no token. On the demo, ask "Where is my spare disk kept?"
with Personal sources on, then off. The name `notes` is then taken, so a file entry may not use it.
Not allowed when `NODE_ENV=production`.
