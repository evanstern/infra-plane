# Plan: configured wikis

**Task:** TASK-152 · **Spec:** [spec.md](spec.md)

Follow spec 064 (host access settings) file by file. It is the same layering of app records over a
config file, with the same operations, the same Settings section shape and the same Cedar mapping.

## Pieces

- **core:**
  - wiki config schema and record domain;
  - store port methods;
  - a registry service that builds the effective `Map<string, WikiPort>` and rebuilds it on change;
  - operations `wiki_list`, `wiki_set` and `wiki_remove`;
  - `OperationServices.wikis` becomes a getter or a live map. The docs tools must see changes made
    after start.
- **Adapter version:** `packages/wiki-folder` gains `basis: mtime`. Today it takes a version string.
- **Stores:**
  - `store-memory`;
  - `store-postgres`, with a new migration and tests. These need Docker.
- **Server:**
  - `apps/server`: config `IP_WIKIS_FILE` and its startup error;
  - wiring in both `index.ts` and `createApp`;
  - `apps/api`: routes, with `resourceOfPath` for Cedar;
  - add new page routes to `APP_PAGE_PATTERNS` if any are added. Settings sections may not need
    that.
- **Web:** a Settings "Wikis" section, with the labels quoted in the help note.
- **Demo:**
  - a fixture wiki folder;
  - the demo compose and demo env (`IP_WIKIS_FILE`);
  - a demo eval case if it is cheap: "what does the lab wiki say about X" cites the fixture wiki.
- **Docs:** `docs/wikis.md`, `docs/deploy.md`, help notes.

## Tests (first)

As in spec D4. Keep each assist profile at 15 tools or fewer: `wiki_set` and `wiki_remove` belong
to the Settings profile only.
