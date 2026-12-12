# Context engines, design round 1: report

Task: TASK-135. Brief: `BRIEF.md`. Mock-ups: `index.html` (comparison), `option-a.html`,
`option-b.html`, `option-c.html`. Screenshots: `shots/`. Built by `node build.mjs`; checked and
shot by `node shots.cjs` (needs Playwright; the build does not).

The orchestrator recommends and the operator picks. The last section is the designer's view only.

## What was drawn

Four engines, the same in every option, all placeholders:

| Engine        | Adapter      | Why it is there                                                    |
| ------------- | ------------ | ------------------------------------------------------------------ |
| `akashic`     | `akashic`    | The rich page. Runs as stack `akashic` on `vm-example-03`          |
| `akashic-lab` | `akashic`    | A second instance of one adapter. A row only; it has no page drawn |
| `open-brain`  | `source-mcp` | The thin page: search and fetch only. Personal. Outside the estate |
| `team-wiki`   | `source-mcp` | Unreachable since yesterday. Outside the estate                    |

The frame is the confirmed product mock-up's. `build.mjs` imports the shell pieces, icons, state
table, pills and entity header from `docs/design/product/confirmed/src` and reads its style sheets;
nothing of the frame is copied or redrawn. This round's own sources are in `src/`.

The management content is written once (`src/sections.mjs`) and placed three ways, so the options
differ only in where things live. Three things hold in all of them:

- **Capabilities drive the page.** Each engine's Overview has a "What this engine reports" table:
  one row per capability, a pill (reported, in part, not reported, unknown), and what the
  capability unlocks. A section is drawn only when its capability is reported; otherwise it says
  so in one sentence and offers what infra-plane can still show.
- **Retrieval needs nothing from the engine.** Share of answers, citations over time, stale and
  gone citations, timeouts, latency, most cited documents and "where it did not help" are all
  counted from infra-plane's own per-answer records. The Retrieval section is therefore identical
  for Akashic, Open Brain and an engine that is unreachable. This is the cheapest part to build
  and the part that answers "is this engine earning its place".
- **Every write is a plan.** Reload, resync of one repository, a setting, a secret reference,
  add, remove and a captured item carry the "makes a plan" mark and open the plan page (`#plan`).

## Option A: engines as an Estate group

Tree group **Context engines** under the realm, beside the shares. `/estate/engines` is a table.
Each engine is an entity page with six tabs: Overview, Corpus, Retrieval, Health, Changes,
Settings.

**Strengths**

- One obvious place, and one list of every engine. The operator's own words were "a list of
  Context Engines in the Estate list"; this is that.
- The entity frame gives engines what every entity has for free: a top flag in the tree, a place
  in the Inbox, the Changes tab, the assistant profile of the deepest route, the narrow tab menu.
- One page shape for every engine. A thin engine has the same tabs with less on them, so a
  second or third adapter needs no new layout.
- Six tabs, two under the cap. Room for a Graph tab if TASK-80 wants one.

**Risks**

- It widens what "Estate" means. Today the tree is things that run (realm, node, VM, stack,
  service) plus shares. An engine is a thing infra-plane reads from. Open Brain is not in the
  estate at all, yet it gets a row in the Estate tree.
- Akashic appears twice: as stack `akashic` under `vm-example-03` and as engine `akashic` in the
  group. The two pages link to each other (`#akashic` Overview "Runs on", `#service-akashic`
  "Serves knowledge"), but the link needs a declared relation, and a flag about one thing can
  show in two places.
- Health is split in a way the operator must learn: the engine's Health tab is reachability and
  engine metrics; the stack's Health tab is containers and checks.
- Corpus on a thin engine is a tab whose content is "not reported" plus a sample search. SPEC §7.2
  says a tab appears only when the entity has something to show. The brief asked for the tab; the
  operator may prefer to drop it and move the sample search to Overview.

**New port capabilities**

| Capability                 | What it adds to the port                                                     | Akashic source                 | `source-mcp` |
| -------------------------- | ---------------------------------------------------------------------------- | ------------------------------ | ------------ |
| `corpus(deadline)`         | Collections with counts, parsers, indexed version, last sync                 | `list_repos`, `list_knowledge` | Not reported |
| `freshness` (in corpus)    | Per collection: synced, behind, failed, with a reason                        | `list_repos` last-parsed time  | Not reported |
| `reload(target, deadline)` | Ask the engine to resync one collection or all. Called only from a plan step | `reload_data`                  | Not reported |
| `stats(deadline)`          | Engine-side numbers: latency by stage, queue depth                           | Prometheus `/metrics`          | Not reported |
| `write(item, deadline)`    | Store one approved captured item. Called only from a plan step (TASK-4)      | `add_knowledge`                | Not reported |
| `capabilities()` extended  | Reports which of the above the adapter fills                                 |                                |              |

Each is optional and reported through `capabilities()`, as versions are today. A change to the
port contract supersedes ADR-0015 with a new ADR. Retrieval, reachability and "last search" need
no port change: they come from infra-plane's own records and from the calls it already makes.
Reading `/metrics` is an adapter detail behind `stats()`, not a second port.

**Cards it would create**

1. ADR and contract: optional `corpus`, `reload`, `stats`, `write` on the context-source port.
2. Engines in the Estate: tree group, `/estate/engines`, engine entity frame with Overview and
   the capabilities table; move Settings > Sources here and redirect the old address.
3. Retrieval tab from the per-answer citation records (no port change). Takes TASK-52's results.
4. Akashic adapter: `corpus()` and freshness; the Corpus tab.
5. Akashic adapter: `reload()` as a plan kind; Resync and Reload buttons.
6. Engine health: reachability history, an inbox item for an unreachable engine, `stats()`.
7. Engine settings: values with their origin, edits as plans in the in-app layer (extends
   TASK-113), secret reference picker.
8. Add and remove engine: adapter schema form, test search, plan.
9. Engine relation to a workload: declare that a service runs an engine; links both ways.
10. Assist profile `estate.engine` and `estate.engines`; "search only this engine" tool.
11. Sources line: engine names as links; name engines that were not searched, with the reason.
12. Coverage: the Documented cell's card naming engines.

## Option B: engines as a knowledge lens of the Estate

The tree does not change. The Estate page gains a second view, **Knowledge**, beside Coverage: a
matrix of engines against Reachable, Search, Versions, Corpus, Freshness, Citation quality and
Personal. Each engine has one full-width report page with **Try a search** at the top, a sticky
section bar, and sections in place of tabs.

**Strengths**

- It keeps the Estate honest: the tree stays "what runs". Nothing external is drawn as part of
  the estate.
- The lens is the capability rule made visible. Thin and rich engines are compared in one glance
  before any page is opened, and a new capability is a new column.
- Try a search at the top lets the operator judge an engine with their own query in one step.
  That is the fastest route to "why did it not cite X".
- The Documented column gets a real drill-down, **Documented by**: services against engines,
  with counts. It also shows services documented only in a personal engine.
- The unreachable engine reads well as a row of unknowns.

**Risks**

- It is not what the operator asked for. There is no list of engines "in the Estate list"; an
  engine is found through a view switch on the Estate page.
- Engines are not entities, so they get nothing from the entity frame: no tree flag, no fixed
  Changes tab, no tab menu on narrow screens. The report page is long: on a phone Akashic's page
  is well over 3,000 px, with only the section bar to move in it.
- A second matrix has to stay a matrix. With four engines it is a table with seven icon columns
  and three of them are constant for most rows. It earns its place at eight or more engines, not
  at two.
- "Citation quality" as one cell hides a judgment (which threshold makes it stale?) that someone
  must define and defend.
- The report page is a new page type beside entity pages and the six reports. That is more frame
  to build and to keep consistent.

**New port capabilities.** The same as A. In addition, the lens wants a cheap `probe()` or uses
the last search outcome for Reachable; the mock-up assumes the last outcome, so no new call.
"Search only this engine" is a route on the query path that skips the fan-out, not a port change.

**Cards it would create.** Cards 1, 3 to 8, 10, 11 of A, and in place of 2, 9 and 12:

- Knowledge view of the Estate page: the lens matrix and its legend.
- Documented by: services against engines (needs a way to tell which service a document is
  about; see TASK-114).
- Engine report page type: sections, section bar, Try a search.

## Option C: engines on the workload, knowledge on the service

The engine attaches to what runs it. Service `akashic` gains an **Engine** tab with Corpus,
Retrieval and Settings inside it, and an engine mark in the tree and the matrix. Engines with no
workload in the estate sit in a tree group **External engines** and get an entity page of their
own.

**Strengths**

- One Akashic, not two. Its containers, backups, logs, health and what it knows are one page.
  When Akashic is slow, the cause (the VM's disk) and the effect (timeouts in answers) are one
  click apart.
- It matches the object model as it stands: a service is the thing; serving knowledge is
  something a service does.
- No new top-level entity kind for engines that run in the estate.

**Risks**

- **The tab cap bites at once.** A service has eight tabs already (Overview, Backups, Health,
  Changes, Dependencies, Logs, Docs, Secrets). Engine is the ninth concern. The mock-up folds
  Secrets into the Overview; any other choice folds something equally used. Inside the Engine tab
  a second row of navigation (Corpus, Retrieval, Settings) is needed, which is tabs within tabs.
- **Two page shapes for one concept.** Akashic's knowledge is a tab on a service; Open Brain's is
  an entity page. The second Akashic instance, `akashic-lab`, has no workload here, so it lands in
  External engines while the first is a service. Where an engine lives changes if someone moves
  it or declares its workload.
- **No list of all engines.** The External engines page lists three of four and has to add an
  "also serving knowledge" box for the fourth. This is the opposite of what was asked.
- It assumes a one-to-one match of engine and service. Akashic is two containers; an engine
  behind a proxy or shared by two realms does not fit.
- Docs and Engine sit side by side on the same page and will be confused: Docs is documents about
  Akashic, Engine is documents Akashic holds.
- Settings for the engine (infra-plane's configuration of how it reads Akashic) sit on a page
  that otherwise describes Akashic itself. A reader can take the deadline for Akashic's own.

**New port capabilities.** The same as A, plus a hard dependency on the relation "service runs
engine" (A's card 9), which is optional in A and B and structural here.

**Cards it would create.** Cards 1, 3 to 8, 10, 11, 12 of A, and:

- Engine tab on the service page, with its inner navigation; the fold rule for the ninth tab
  (a change to SPEC §7.2).
- Engine mark in the tree and matrix.
- External engines group and external engine entity page.
- Engine-to-workload relation, required before anything else ships.

## The five questions

| Question                 | A                                                                                                                                                               | B                                                                                                          | C                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1. Matrix: Documented    | The cell stays one pill. Hover or focus opens a card: each engine, its count, what kind of documents. Names open engines.                                       | The column heading and each cell open **Documented by** in the Knowledge view: services against engines.   | The card of A. Akashic's name opens the service's Engine tab, the others an external page. The full list is on the Docs tab.   |
| 2. Assistant, Here I can | Profile `estate.engine` on every engine tab; `estate.engines` on the list. Six chips drawn for Akashic, four for a thin engine, with its limit in one sentence. | The same profiles. Try a search is on the page, so the "search only" chip is a shortcut, not the only way. | The service profile gains the engine chips on every tab of the service, which pushes its tool count up. External engines as A. |
| 3. Sources line          | Engine name links to its entity page. An engine that was not searched is named with the reason.                                                                 | Links to the report page. Same naming of engines not searched.                                             | Links to an Engine tab or an external page, by where the engine runs.                                                          |
| 4. Add engine            | Button on the list. Drawn in full at `option-a.html#add`: adapter, `source-mcp` form, test search, plan.                                                        | Button on the lens. Same flow.                                                                             | Button on External engines. Same flow; the new engine is external until a workload is linked.                                  |
| 5. Capture (TASK-53)     | Approval stays in the Inbox. A count line on Overview; the queue and what was written on the Changes tab.                                                       | Approval in the Inbox. A Captured section on the report page.                                              | Approval in the Inbox. A line on the service Overview; the queue under Engine, Retrieval.                                      |

Capture in all three: the section shows only when the adapter reports it can take writes, so it
shows for `akashic` and not for the MCP engines. The engine page is where captured items are
seen; the Inbox is where they are decided. No option adds a second place to approve.

## Things the mock-ups decide that the brief did not

Each needs the operator's word before a spec.

1. **The endpoint is shown on the engine's Settings.** Settings > Sources hides the URL today
   (spec 071 D8). Editing a value in app is not possible without showing it. The token stays a
   reference name only.
2. **Add engine has no token field.** The form offers a picker of secret reference names. The
   secret itself is created elsewhere (Secrets, TASK-44). This keeps a token out of every form
   and out of the assistant's reach.
3. **Remove does not delete a file entry.** The plan switches the engine off in the in-app layer.
   Akashic, configured in the environment, can only be switched off, not removed.
4. **Repositories stay Akashic's to manage.** The Corpus section reads and can ask for a resync.
   Adding or removing a repository stays an Akashic command-line action, as its README says.
5. **An unreachable engine opens an inbox item** and takes the tree flag. Its page keeps showing
   what infra-plane's own records hold, and marks what only the engine could report as unknown.
6. **Tabs in the mock-ups are links** (`role="tab"` on anchors) so that every screen has a
   fragment. In the app they are the entity's tab routes, as built.

## Proposed design-system additions

None is used outside this round's files. Each is a proposal, in `src/kit.mjs` and
`src/engines.css`.

- **State families.** `Engine` (reachable, slow, unreachable, not searched yet), `Sync` (synced,
  behind, failed), `Capability` (reported, in part, not reported, unknown). All use existing hues
  and rungs. `Engine` could instead reuse the proposed `Check` family; it is kept apart because
  "unreachable" must rank as an inbox item and "not searched yet" has no `Check` twin.
- **Icons.** `engine` (Lucide library), `external` (arrow up right), `repo`.
- **Origin tag.** A small bordered tag for where a setting comes from: file, environment, in app,
  default. "In app" uses the selected background, default is dashed. Also useful for TASK-113
  everywhere else.
- **Secret reference chip.** A dashed mono chip with a key icon: a name, never a value.
- **Tag.** A neutral bordered label for adapter, parser, "personal", "proposed". Today the
  mock-ups have pills (state) and chips (citations, filters) and nothing for a plain attribute.
- **Stat row.** Six figures in one bordered row for Retrieval. The confirmed mock-up has a stat
  block for the assistant only.
- **Stacking table.** A table whose rows become labelled stacks under 700 px, as the built
  Backups page does by hand.
- **Empty state for "not reported".** A dashed sunken box: what is missing, why, what to use
  instead.

## Weak points of the mock-ups themselves

- The assistant panel is drawn empty only. No engine conversation is played.
- `akashic-lab` has no page. Only A's list, B's lens and C's group show that a second instance
  fits.
- The plan page is one plan (add engine) standing in for every plan kind.
- The Akashic adapter's own form in Add engine is not drawn; only `source-mcp`, as briefed.
- Narrow screens were checked for the list and one engine page per option only. B's report page
  at 390 px is very long.
- Figures are invented. The Retrieval numbers assume per-answer records hold the engine of each
  citation and of each timed-out search; that should be checked against the store before card 3.

## Designer's view (a recommendation, not the decision)

**Option A, with two things taken from B.**

A is the only option that gives what was asked for in the operator's words, one page shape for
every engine, and one list. It costs one honest oddity: something outside the estate sits in the
Estate tree. Shares already set that precedent for "things the estate depends on", and the group
is labelled.

From B, take **Try a search** as a card at the top of the Overview tab (in A it is under Corpus,
which is the wrong place for a thin engine), and **Documented by** as the drill-down behind the
Documented column heading, in place of or beside the hover card. B's lens itself is not worth a
second matrix until there are many more engines; A's list can carry a "Reports" column of compact
capability pills if the comparison is wanted.

C is not recommended. It breaks the eight-tab rule on its first page, gives one concept two page
shapes, and has no list of engines. Its one real strength, that Akashic the workload and Akashic
the engine are one click apart, is kept in A by the two links, which need the same relation card.

Suggested first slice if A is picked: cards 2, 3 and 11 (the group and list, Overview with the
capabilities table, Retrieval from existing records, links from the Sources line). None of them
changes the port, and together they replace Settings > Sources with something useful for every
engine, thin or rich.
