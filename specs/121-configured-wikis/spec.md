# Feature spec: The assistant reads configured wikis besides the app docs

**Task:** TASK-152 · **Spec:** 121 · **Wave:** 5, lane A · **Created:** 2026-12-13

## Why

TASK-123 (spec 096, ADR-0081) built a wiki port, a folder adapter and the docs tools. Only the
bundled `app-docs` wiki is wired today. Other wikis use the same format, such as a repository's
grounding wiki or a homelab wiki. Evan's standing rules apply:
- choices are configurable in the app and by config;
- there are several adapters;
- each adapter has a docs page good enough for AI-guided setup;
- config is schema-checked at startup.

The pattern to follow is host access (spec 064, ADR-0043): records kept in the app are layered over a
config file.

## What changes

### D1. Wiki configuration

- **The file.** `IP_WIKIS_FILE` points to a YAML or JSON file listing wikis. The zod schema has:
  - `name`: kebab-case, unique, and not `app-docs`;
  - `label`;
  - `adapter`: `folder` now; the enum leaves room for `git` later;
  - `path`: the folder inside the container;
  - `version`: how the version is set. Either `{ basis: "fixed", value }` or
    `{ basis: "mtime" }`, which uses the newest note's modification time;
  - `enabled`: default true.

  Startup errors name the docs page.
- **Records in the app.** The same shape is stored as a record (store-memory and store-postgres,
  with a migration). An app record overrides the file entry with the same name. A record can also
  disable a file entry. This is the host-access layering, and it is not written back to the file.
- **The effective set** is the bundled `app-docs` (unless `IP_APP_DOCS=off`) plus the configured
  wikis. It is rebuilt when a record changes, with no restart.

### D2. Operations and Settings

- **Operations.** These follow `host_access_list` and `host_access_set`:
  - `wiki_list` is a read. It returns the effective wikis, each with its origin (bundled, file or
    app), note count, version and the problems `validate()` found.
  - `wiki_set` and `wiki_remove` are record operations. They are operator-only, with a preview, an
    inverse and a version conflict check.
  - Map them under Cedar: `resourceOfPath` and `planResourceKey`, where those apply.
- **Settings page.** Settings gets a "Wikis" section. It shows a table (name, label, origin, notes,
  version, problems) and an add or edit form for folder wikis. A wiki whose folder is unreadable or
  malformed is listed with its problems. It does not block the other wikis.
- **Docs tools.** `docs_index`, `docs_search` and `docs_read` take `wiki` as they do today.
  `docs_index` lists every effective wiki. A `docs_read` result is cited as a document with that
  wiki's name as the source, its label, and its version.

### D3. Docs and help wiki

- `docs/wikis.md` is the adapter page. It has the folder adapter's keys, a copy-paste example
  file, how to mount a folder into the container, how to verify it (Settings > Wikis, then ask "what
  does the X wiki say about Y"), and the format the wiki must follow (link to the format rules in
  ADR-0081).
- `docs/deploy.md` gets a row for `IP_WIKIS_FILE`.
- Help wiki notes:
  - a `task` note, "add-a-wiki";
  - the `settings` page note links to it;
  - the INDEX and the wiki check stay green.

### D4. Tests

- Config: the file is parsed, and a bad file fails with an error that names the doc page. A record
  overrides a file entry and can disable one.
- An unreadable folder gives a problem, not a crash.
- The docs tools reach a second wiki and cite it with its version. Removing the record drops the
  wiki from the next turn.
- Web: the Settings section shows the list and the form; e2e is one walk, demo only. The demo stack
  configures a second fixture wiki (a small folder under the demo fixtures, with no site data).

## Acceptance (from the card)

1. A deployment can configure a second wiki by config and in the app, without a code change.
2. The docs tools list, search and read a configured wiki and cite its notes as documents with that
   wiki's version.
3. A malformed wiki is reported at startup and in Settings without blocking the others.
