# Wikis: more notes for the assistant to read

The assistant answers how-to questions from the app's own help wiki (`app-docs`, see "App docs" in
`docs/deploy.md`). Other wikis of the same format, such as a repository's grounding wiki or a
homelab wiki, can be added by configuration, so a question like "what does the lab wiki say about
the boot order" gets an answer cited from that wiki. The decisions are ADR-0081 (the wiki and its
tools) and the design is `specs/121-configured-wikis/`.

This page is written so a person, or an assistant helping a person, can set a wiki up from start
to finish: pick the adapter, write the file, mount the folder, verify it.

## How a wiki is added

A wiki can be added in two places, and they layer the way host access does (`docs/host-hygiene.md`):

1. **The wikis file.** `IP_WIKIS_FILE` points to a YAML or JSON file that lists wikis. It is the
   baseline, checked at start-up.
2. **Settings > Wikis.** A record kept in the app. It can add a wiki the file does not have, change
   the fields the file sets (the app's value wins), or disable a file wiki. Removing the record
   puts the file's entry back. The app never writes to the file.

The effective set is the bundled `app-docs` (unless `IP_APP_DOCS=off`) plus the configured wikis.
A change in Settings reaches the assistant on its next turn, with no restart.

## Adapters

| Adapter  | Reads                                 | Status |
| -------- | ------------------------------------- | ------ |
| `folder` | a folder inside the container         | ready  |
| `git`    | a repository, cloned and kept current | later  |

An adapter is chosen by the `adapter` key. Only `folder` exists today; any other value stops the
server at start-up with an error that names this page.

### The folder adapter

It reads a folder of Markdown notes once, when the wiki is loaded, and serves them from memory. It
does not write, follows no network, and never reads outside the folder.

| Key       | Required | Meaning                                                                                                     |
| --------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `name`    | yes      | Kebab-case and unique, for example `lab-wiki`. The assistant addresses the wiki by it. `app-docs` is taken. |
| `label`   | yes      | The name people see in Settings and in a citation, for example `Lab wiki`.                                  |
| `adapter` | yes      | `folder`.                                                                                                   |
| `path`    | yes      | The folder inside the container (an absolute path) that holds `INDEX.md` and the notes.                     |
| `version` | yes      | How the version a citation carries is set; see below.                                                       |
| `enabled` | no       | `true` by default. `false` keeps the entry and stops the assistant reading it.                              |

`version` is one of:

- `{ basis: fixed, value: "2026.1" }`: the text you give. Change it when you change the wiki.
- `{ basis: mtime }`: the modification time of the newest note, as an ISO timestamp. It moves when a
  note does. The time is read when the wiki is loaded (at start-up, and when a wiki is saved in
  Settings), so a restart or a save in Settings picks up a note changed on disk.

A citation of a note shows the wiki's label and this version, as a document: "Lab wiki: Boot order,
version demo-1". It is never shown as live state.

## The wikis file

`IP_WIKIS_FILE` is a path to a YAML or JSON file. The top level is `{ wikis: [...] }` or the list
itself. Copy and edit this example (`example.internal` and the paths are placeholders):

```yaml
wikis:
  - name: lab-wiki
    label: Lab wiki
    adapter: folder
    path: /wikis/lab
    version:
      basis: fixed
      value: "2026.1"
  - name: repo-wiki
    label: Repository wiki
    adapter: folder
    path: /wikis/repo
    version:
      basis: mtime
    enabled: true
```

The file is checked at start-up. A bad entry stops the server with one line per problem that names
the file, the entry, the key and this page, for example:

```
IP_WIKIS_FILE: /etc/infra-plane/wikis.yaml: [0] "lab-wiki": path: must be an absolute path inside the container; see docs/wikis.md
```

What is checked: every key above; no unknown keys; names are kebab-case and unique; `app-docs` is
refused; `adapter` is a known adapter; `path` is absolute; `version` is one of the two forms.

A folder that cannot be read at start-up is **not** a start-up error: that wiki is logged and
listed in Settings with its problem, and the other wikis are served. The same is true of a wiki
with a few bad notes: the valid notes are served and the bad ones are reported.

## Mount a folder into the container

The folder must exist inside the container, so mount it read-only. With Compose:

```yaml
services:
  app:
    environment:
      IP_WIKIS_FILE: /etc/infra-plane/wikis.yaml
    volumes:
      - ./wikis.yaml:/etc/infra-plane/wikis.yaml:ro
      - /srv/notes/lab-wiki:/wikis/lab:ro
```

`/wikis/lab` is the `path` in the file. The file and the folder come from your deployment
configuration, not from this repository; the demo stack ships a placeholder pair in
`deploy/demo/` (`wikis.yaml` and `wikis/lab`) that you can read as a working example.

## The format a wiki must follow

The folder adapter reads the format of ADR-0081 (decision 2), the same as the app's own help wiki
and a pdlc grounding wiki:

- `INDEX.md` starts with `Start at [[note]].` and lists every note once under `##` headings, one
  line each: `- [[name]] — when to read it.`
- One note per file, `<name>.md`, with front matter:

  ```
  ---
  name: boot-order
  title: Boot order after a power cut
  description: One line on when to read it.
  kind: concept
  page: null
  related: [maintenance-window]
  ---
  ```

  `name` is the file name. `kind` is `page`, `task`, `concept` or `overview`. `page` is the app path
  where the thing is done, and it is required for a `page` or `task` note; a `concept` or an
  `overview` has `page: null`. `related` is an inline list (`[a, b]`) or a block list; it may be
  empty (`[]`).
- Notes link to each other with `[[name]]`, `[[name#Section]]` or `[[name|alias]]`. A link that
  names no note, a note missing from the index and a note nothing links to are reported as
  problems, so they show in Settings.

A note whose front matter is unusable is reported and not served; every other note is.

## Verify it

1. Open Settings and find "Wikis". The wiki is listed with its origin ("wikis file" or "app"), the
   number of notes, its version and its problems. A status other than ok says what to fix.
2. Ask the assistant: "What does the lab wiki say about the boot order?" (use your wiki's name and
   a topic it holds). The answer cites the note as a document, with the wiki's label and version.
3. Ask "which wikis can you read?" to see the list the assistant has (`docs_index`, and `wiki_list`
   when a wiki is configured).

## Settings > Wikis

The section lists every wiki: the bundled one and the configured ones. "Add wiki" takes a name, a
label, the folder and the version rule. "Edit" changes the app's record for a wiki, "Disable" and
"Enable" switch it, and "Remove" (an app wiki) or "Reset" (a file wiki with an override) drops the
app's record. The folder is never touched. An operator confirms each change; each is audited.

## If it does not work

| You see                                    | Cause and fix                                                                    |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| The server stops with `IP_WIKIS_FILE: ...` | The file is invalid; the line names the entry and the key. Fix it and restart.   |
| Status "cannot be read"                    | The `path` does not exist in the container. Check the volume mount and the path. |
| Status "problems"                          | The wiki is served; each problem names a note or the index. Fix the notes.       |
| The assistant does not know the wiki       | The wiki is disabled, or the model has tool calling off (see `docs/deploy.md`).  |
| A note change is not seen                  | The wiki is read when it is loaded. Save the wiki in Settings, or restart.       |
