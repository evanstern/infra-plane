# infra-plane: product design spec

Task: TASK-96. Written 2026-12-11 against the decision record
[`docs/decisions/task-96-product-ia.md`](../../decisions/task-96-product-ia.md).

This is the long-term design of the web product: what the operator sees, where each roadmap
feature lives, and how the assistant fits on every page. It is written for a builder who was not
in the design rounds. It is not a feature spec. Each roadmap card still gets its own Spec Kit spec
when its turn comes; that spec takes its screens, states and patterns from here.

## 1. Status of what is written here

Every rule in this document has one of four sources. Where it matters, the rule carries its tag.

| Tag              | Meaning                                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Operator**     | Decided by the operator in the decision record. Binding on the build.                                                                                            |
| **Orchestrator** | One of the three orchestrator's calls in the decision record. Stands unless the operator overrules it in review.                                                 |
| **TASK-89**      | Follows the assistant capabilities proposal. The operator has answered its open decisions, but the architecture is a proposal until TASK-89 ratifies it as ADRs. |
| **Spec**         | This spec's own proposal, where the sources were silent. The card that builds it may change it in its own spec, and says so.                                     |

Untagged statements describe what is already built, or restate an accepted ADR.

Sources, in order of authority:

1. The decision record (the operator's pick, the nine answers, the required change).
2. Accepted ADRs in [`docs/adr/`](../../adr/README.md).
3. The assistant capabilities proposal,
   [`docs/design/assistant/capabilities.md`](../assistant/capabilities.md).
4. The round briefs: [round 1](round-1/BRIEF.md), [round 2](round-2/BRIEF.md) and its
   [amendment](round-2/AMENDMENT.md).
5. The mock-ups. The confirmed design is drawn at
   [`confirmed/hybrid.html`](confirmed/hybrid.html), with its overview at
   [`confirmed/index.html`](confirmed/index.html). Rounds [1](round-1/index.html) and
   [2](round-2/index.html) stay as they were shown.

The design-system changes this spec needs are in
[`docs/design/design-system/additions-proposal.md`](../design-system/additions-proposal.md).

Context engines (§7.4, and the places that cite it) were decided later, in TASK-135, against a
second decision record,
[`docs/decisions/task-135-context-engines.md`](../../decisions/task-135-context-engines.md). There
the tag (Operator.) means that record.

All examples use placeholders (`example.internal`, `vm-example-01`, `demo-operator`), as
ADR-0002 requires.

## 2. Purpose and people

infra-plane is a control plane for a homelab. Its job in the UI is to say what needs the
operator, show the proof, and make every change a reviewed plan.

| Person or principal  | What they do in the product                                                                                                                                                                                                 | Status                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| **Operator**         | A signed-in person (ADR-0013). Reads everything, approves plans, records restore proofs, snoozes and dismisses.                                                                                                             | Built                                |
| **Agent**            | A principal with a revocable key (ADR-0008). Reads, proposes plans, runs investigations. Never approves, never records a proof. It appears in the UI as an actor tag, as the owner of a run, and as the proposer of a plan. | Built (keys, MCP); runs with TASK-54 |
| **The assistant**    | Not a principal. A chat tool call runs as the signed-in operator and is recorded "via assistant".                                                                                                                           | TASK-89                              |
| **Household viewer** | A person who is not an operator. Sees whether the services they use are up, on a separate status page.                                                                                                                      | Later (TASK-84, after TASK-71)       |

The product is designed for one operator first. More than one person arrives with the policy
engine (TASK-71); until then "the operator" is whoever is signed in.

## 3. Design principles

These are what the two rounds settled. A screen that breaks one needs a reason written in its
spec.

1. **Estate is the structure, the Inbox is the queue.** (Operator.) Every fact lives on the
   thing it is about: the estate tree, entity pages with tabs, the coverage matrix. What needs
   the operator is one ranked list. Do not grow the top bar or the tree into a sidebar of
   sections; that was option A, and it was rejected.
2. **One item per decision.** An inbox item is something the operator decides, not something
   that happened. An image update and its deploy plan are one item. A plan an agent proposed
   belongs to its run.
3. **Every claim shows its proof.** An evidence row names its source and its age. An answer
   sentence carries a citation (ADR-0010). A tool result is cited evidence like any other.
4. **Every external change is a plan.** Plan, approve, apply, at the gate (ADR-0009). Every
   approval shows the raw change. The UI adds friction; the gate enforces.
5. **Healthy things stay quiet, and quiet is accounted for.** What was checked and found fine is
   one panel of counts, each opening its report, beside the list of sources that are reporting.
6. **State is legible from across the room.** Signal's rules hold on every screen: icon plus
   label, the three rungs, amber only for destructive, red only for failure or refusal.
7. **The assistant is the same conversation everywhere.** One conversation model, one set of
   chat patterns, in the panel and on the Ask screen. A view tailors it with data, never with
   bespoke tools.
8. **No path is the only path.** A report is reachable from the matrix, the command bar and the
   Quiet panel. An entity is reachable from the tree, the command bar and any row that names it.
9. **Rank is said in words.** The inbox's three groups are headings with a count. Rank never
   rests on hue or on order alone.

## 4. Object model as the UI sees it

"Page" means the object has its own address and an entity header. "Row" means it appears only
inside another object's page.

| Object                     | What it is                                                                                                                             | In the UI                                                         | Arrives with          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------- |
| Realm                      | The whole estate, one per deployment (`example.internal`)                                                                              | The root of the tree; its page is the coverage matrix             | TASK-97, TASK-46      |
| Node                       | A hypervisor host                                                                                                                      | Page                                                              | Built (list); TASK-97 |
| VM                         | A virtual machine on a node                                                                                                            | Page                                                              | Built (`/vms/:vmid`)  |
| Stack                      | A set of containers deployed together on a VM                                                                                          | Page                                                              | TASK-45               |
| Service                    | What a person uses or depends on (`photos`); the matrix's row                                                                          | Page                                                              | TASK-46               |
| Container, volume, network | Parts of a stack                                                                                                                       | Rows on the stack page                                            | TASK-45               |
| Share                      | A network share that services mount                                                                                                    | Page                                                              | TASK-43               |
| Context engine             | An external system that answers search and fetch behind the context-source port (`akashic`, `open-brain`); one per configured instance | Page                                                              | §7.4 (CE-1)           |
| Backup subject             | A thing that should be backed up: a VM or a declared service (spec 030)                                                                | The Backups tab of its VM or service; a row of the Backups report | Built (TASK-39)       |
| Backup, restore proof      | One backup artifact; one dated proof of a restore                                                                                      | Rows on the Backups tab                                           | Built                 |
| Snapshot                   | A VM snapshot; safety snapshots are marked apart                                                                                       | Rows on the VM's Snapshots tab                                    | Built; TASK-64        |
| Check                      | One health check of an entity                                                                                                          | Rows on the Health tab and report                                 | TASK-66               |
| Expiry                     | A certificate, domain, key or tunnel with an end date                                                                                  | Rows on the Health tab and the Expiry report                      | TASK-41               |
| Secret                     | A secret's name, age and last rotation. Never its value                                                                                | Rows on the Secrets tab and the Secrets page                      | TASK-44               |
| Dependency                 | A typed relation between two entities ("reads share", "routes to")                                                                     | Rows on the Dependencies tab; the blast radius list               | TASK-47               |
| Plan                       | A proposed change with its raw action, awaiting approval                                                                               | Page                                                              | Built                 |
| Deploy                     | An applied plan of kind deploy, with a rollback                                                                                        | Rows on the Changes tab                                           | TASK-59               |
| Event                      | One thing that happened, with time, actor and target                                                                                   | Rows on the Timeline and on Changes tabs                          | TASK-69               |
| Alert                      | A firing condition from a check or an external source                                                                                  | A Timeline row; evidence of an incident                           | TASK-68               |
| Incident                   | Alerts and events grouped, with notes and a resolution                                                                                 | Page                                                              | TASK-70               |
| Run                        | One agent task in A2A states, with its tool calls                                                                                      | Page                                                              | TASK-54, TASK-56      |
| Schedule                   | A recurring job infra-plane owns                                                                                                       | Rows on Agents                                                    | TASK-38               |
| Runbook                    | A document whose steps can run                                                                                                         | Page                                                              | TASK-77               |
| Conversation               | An Ask or panel conversation, with profile and context per turn                                                                        | Page (the Ask screen)                                             | Built; TASK-94        |
| Inbox item                 | One decision waiting for the operator, with evidence and a next action                                                                 | A row of the Inbox with an evidence view at its own address       | TASK-98               |
| Audit entry                | One recorded action in the hash-chained log                                                                                            | Rows on Audit                                                     | Built                 |
| Agent key                  | A principal's credential and its tool set                                                                                              | Rows on Agent keys                                                | Built; TASK-90        |

Rules:

- An entity that has a page has one address, one entity header and a fixed tab order (§7.2).
- A backup subject is not a second entity. The built `/backups/:key` page is the Backups tab of
  the VM or service the subject names. (Spec.)
- An object that is only a row links to the page that holds it, with the row in view.

## 5. Navigation and the shell

Built by TASK-97, with the command bar from TASK-100 and the Assistant button from TASK-99.

### 5.1 Header

One header on every page, left to right:

1. **Wordmark.** Links to the landing page.
2. **Command bar field.** "Go to, run or ask", with the hint Ctrl or Cmd+K (§5.2).
3. **Top bar links** (§5.3).
4. **Assistant button**, with the hint Ctrl or Cmd+J (§11.1).
5. **Theme toggle**, as built.
6. **User menu** (§5.4).

A "Skip to content" link is the first focusable element.

### 5.2 Command bar

Built by TASK-100. The bar does three jobs and shows no answers itself.

| Group     | What it lists                                                          | On Enter                                                               |
| --------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Go to** | Entities, pages, the six reports under "Reports", recent conversations | Opens the address                                                      |
| **Run**   | Actions the current view or entity offers                              | Opens the action's plan or form. Nothing is written from the bar       |
| **Ask**   | The typed text, when it matches nothing or ends in a question mark     | Hands the text to the assistant panel with the current view as context |

- Opened on an entity page, the bar shows a scope chip naming that entity; go-to results inside
  it rank first, and a question is asked about it.
- Until the panel exists, Ask opens the Ask screen with the text in the prompt field. (Spec.)
- "Ask" and "All conversations" are go-to entries, because neither is a top bar link.

### 5.3 Top bar

Five links, in this order: **Inbox**, **Estate**, **Plans**, **Timeline**, **Agents**.
(Operator: the landing page is the Inbox.)

- A count is plain text beside the label ("Inbox 8", "Plans 2", "Agents 1"). The accessible name
  says what is counted: "Inbox, 8 items need you". No count bubble.
- Counts shown: Inbox, the items not snoozed; Plans, plans pending; Agents, runs in
  input-required.
- The current section is marked with `aria-current="page"`. Entity pages and reports mark
  Estate.
- Ask is not a top bar link. The Assistant button is the way in; the full Ask screen is reached
  from the panel's "Open in Ask" and from the command bar.
- From 1280 px all five links show. Under that, the Inbox link stays with its count and the
  other four become one **menu button** (§5.6). The button is labelled with the current section,
  or "More" on the Inbox, and shows no counts; the menu's own rows do.

### 5.4 User menu

Opens from the operator's actor tag. It holds **Audit**, **Policy**, **Secrets**,
**Settings** and **Sign out**. Agent keys are a section of Settings (spec 163). A link whose page is not built yet is left out, not shown
disabled. (Spec.)

Settings is five tabs (General, Access, Sources, Assistant, Alerts and audit), where each section
is one line that opens in place (spec 163). It also holds the panel's docked or overlay choice
(§11.2), runtimes, models, notification routing and the realm manifest as those cards land (§14). Context engines are not
in Settings: they are in the Estate (§7.4), and Settings links there (§12).

### 5.5 Estate tree

A left column on the Estate pages and entity pages only. The Inbox, Plans, Timeline and Agents
use the full width.

- Levels: realm, node, VM, stack, service. Shares sit under the realm in their own group.
  **Context engines** sit under the realm in a second group, beside the shares: one row per
  engine with its top flag, whether or not the engine runs in the estate (§7.4). (Operator.) A
  cluster level and system containers arrive with TASK-81; unadopted devices in their own group
  with TASK-79.
- Each row: a kind icon, the name in mono, and the entity's **top flag**: the most urgent state
  among its own and its children's, as one compact pill. A row with no flag shows none.
- The current entity is marked with `aria-current`. The tree is a tree widget: arrow keys move
  and expand, Enter opens.
- Where the tree is hidden (§5.6), a **Tree** button beside the breadcrumb opens it as a drawer.
  The drawer closes on a choice and on Escape.

### 5.6 Responsive behaviour

The mock-ups were checked at 1600, 1440, 1280, 820 and 390 px. The pixel values below are the
confirmed mock-up's; TASK-97 fixes them in its spec.

| Width          | Header                                                                                                                                     | Estate tree                                                                           | Assistant panel                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1600 and wider | Full: all five links                                                                                                                       | Shown, also with the panel docked                                                     | Docked beside the page, about 420 px                                                                               |
| 1280 to 1599   | Full: all five links                                                                                                                       | Shown; **hidden while the panel is docked**, opened by the Tree button (Orchestrator) | Docked beside the page                                                                                             |
| 1000 to 1279   | The Inbox link stays, with its count. The other four links become one menu button, before the Assistant button is squeezed (Orchestrator)  | Shown without the panel; a drawer with it                                             | Docked beside the page                                                                                             |
| 700 to 999     | As above. Under 900 px the command bar field and the Assistant button lose their key hints; under 800 px the command bar is an icon button | A drawer behind the Tree button                                                       | It cannot push the page: it lies over it whatever the mode, and stays open across pages. The mode toggle is hidden |
| under 700      | Wordmark, command bar as an icon button, Assistant button as an icon, user menu. The five links move to a **bottom tab bar**               | A drawer                                                                              | A full-height sheet with a minimised bar (§11.12)                                                                  |

Also on narrow screens:

- The Inbox's master-detail becomes a list and a pushed evidence page.
- Entity tabs become a menu button that shows the current tab (§7.2).
- The coverage matrix becomes the gaps list (§7.1).
- Tables that cannot fit become stacked rows, as the built Backups page does.

### 5.7 Route map

Route names are this spec's proposal (Spec); TASK-97 settles them. What is decided is that every
address that works today keeps working.

| Address                               | Screen                                                                                              | Today                                                                | Card                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------- |
| `/`                                   | Redirects to `/inbox`                                                                               | Inventory                                                            | TASK-97                      |
| `/inbox`, `/inbox/:item`              | Inbox; the item's evidence view                                                                     | New                                                                  | TASK-98                      |
| `/estate`                             | Coverage matrix; before TASK-46, the realm's list of nodes and VMs (today's Inventory)              | New                                                                  | TASK-97, TASK-46             |
| `/estate/nodes/:node`                 | Node page                                                                                           | Part of Inventory                                                    | TASK-97                      |
| `/estate/vms/:vmid`, `…/:tab`         | VM page                                                                                             | `/vms/:vmid` redirects here                                          | TASK-97                      |
| `/estate/stacks/:stack`, `…/:tab`     | Stack page                                                                                          | New                                                                  | TASK-45                      |
| `/estate/services/:service`, `…/:tab` | Service page                                                                                        | New                                                                  | TASK-46                      |
| `/estate/shares/:share`, `…/:tab`     | Share page                                                                                          | New                                                                  | TASK-43                      |
| `/estate/engines`                     | Context engines: the list (§7.4)                                                                    | New. The Sources section of Settings is retired and links here (§12) | CE-1                         |
| `/estate/engines/:engine`, `…/:tab`   | Engine page. Tabs: `overview` (the default), `corpus`, `retrieval`, `health`, `changes`, `settings` | New                                                                  | CE-1; a card per tab (§14.3) |
| `/estate/engines/new`                 | Add engine                                                                                          | New. `new` is not allowed as an engine's name                        | CE-7                         |
| `/estate/reports/backups`             | Backups report: the built Backups page                                                              | `/backups` redirects here                                            | TASK-97                      |
| `/estate/reports/:report`             | Health, Expiry, Drift, Updates, Hygiene, Logs                                                       | New                                                                  | See §7.3                     |
| `/estate/map`                         | Dependency map                                                                                      | New                                                                  | TASK-47, TASK-80             |
| `/backups/:key`                       | Redirects to the Backups tab of the subject's VM or service                                         | Built subject page                                                   | TASK-97                      |
| `/plans`, `/plans/:id`                | Plans; plan page                                                                                    | Built, kept                                                          | TASK-86                      |
| `/timeline`                           | Timeline                                                                                            | New                                                                  | TASK-69                      |
| `/incidents/:id`                      | Incident page                                                                                       | New                                                                  | TASK-70                      |
| `/agents`, `/agents/runs/:id`         | Agents (runs, schedules, runbooks, reports); run page                                               | New                                                                  | TASK-54, TASK-56             |
| `/agents/runbooks/:id`                | Runbook page                                                                                        | New                                                                  | TASK-77                      |
| `/ask`, `/ask/:id`                    | Ask screen                                                                                          | Built, kept; no top bar link                                         | Built                        |
| `/conversations`                      | All conversations                                                                                   | Built, kept; reached from the rail and the command bar               | Built                        |
| `/audit`                              | Audit                                                                                               | Built, kept; in the user menu                                        | TASK-86                      |
| `/agent-keys`                         | Agent keys                                                                                          | Built, kept; in the user menu                                        | TASK-90                      |
| `/policy`, `/secrets`, `/settings`    | Policy; Secrets; Settings                                                                           | New; in the user menu                                                | TASK-71; TASK-44; TASK-97    |
| `/design`                             | The gallery                                                                                         | Built, kept; not linked                                              | Built                        |
| `/status`                             | Household status page, in its own minimal shell                                                     | New                                                                  | TASK-84                      |

What happens to today's seven links:

- **Inventory** becomes Estate. Its node and VM list is the Estate page until the matrix exists,
  and the node page after.
- **Backups** becomes the Backups report under Estate, and the Backups tab of each subject.
- **Ask** leaves the top bar. The Assistant button and the command bar reach it.
- **Conversations** leaves the top bar. The History rail's "All conversations" link and the
  command bar reach it (decision record of TASK-36, call 1, stands).
- **Plans** stays.
- **Audit** and **Agent keys** move to the user menu.

A tab is part of the address, so a link can open an entity on a tab and the browser's Back
returns to the tab before.

## 6. The Inbox

Built by TASK-98. The landing page. (Operator.)

### 6.1 Layout

- Wide: a list on the left, and on the right the evidence view of the selected item, or the
  Quiet panel when nothing is selected.
- Narrow: the list; selecting an item pushes its evidence view as a page.
- The page heading says how many items need the operator. Under it, one quiet line: how many
  checks are quiet, how many sources are reporting, and a link to Coverage and reports.
- A foot line counts snoozed items and items dismissed this week, with "Show".

### 6.2 Items

An item has: a kind, a state pill, a title that says what is wrong, the entity it is about,
since when (with a word for what the time means: waiting, firing, left, past the limit), a rank
group, and one next action.

**One item per decision.**

- An image update with a deploy plan is the plan's item; the update is evidence.
- A plan an agent proposed inside a run is decided from the run's item, not a second item.
- Alerts that belong to an incident are the incident's item.
- Several flags on one subject that one action would clear are one item. (Spec.)

Item kinds are a registry: a feature slice adds its kind, its evidence rows and its action, and
the Inbox page does not change.

| Kind                           | Pill (family: state)               | Group        | Next action                                                      | From             | Group set by                               |
| ------------------------------ | ---------------------------------- | ------------ | ---------------------------------------------------------------- | ---------------- | ------------------------------------------ |
| Plan awaiting approval         | Plan: pending                      | Cannot wait  | Review and approve                                               | Built            | Round 2                                    |
| Open incident                  | Incident: open                     | Cannot wait  | Acknowledge; open a plan                                         | TASK-70          | Round 2                                    |
| Backup failed verification     | Backup flag: verification failed   | Cannot wait  | Open a plan: back up now                                         | Built            | Round 2                                    |
| Restore failed                 | Backup flag: restore failed        | Cannot wait  | Open the proof; open a plan                                      | Built            | Spec                                       |
| Check down, not in an incident | Check: down                        | Cannot wait  | Open the entity's Health tab                                     | TASK-66          | Spec                                       |
| Expired                        | Expiry: expired                    | Cannot wait  | Open a renewal plan                                              | TASK-41          | Spec                                       |
| No backup                      | Backup flag: no backup             | This week    | Open a plan to add it                                            | Built            | Round 2                                    |
| Backup overdue; size drop      | Backup flag: overdue; size drop    | This week    | Open the Backups tab                                             | Built            | Spec                                       |
| Expiring                       | Expiry: expiring                   | This week    | Open a renewal plan                                              | TASK-41          | Round 2                                    |
| Restore proof stale; unproven  | Backup flag: proof stale; unproven | This week    | Record a restore proof (opens the form); later, schedule a drill | Built; TASK-40   | Round 2                                    |
| Agent run waiting              | Run: input required                | This week    | Open the run; review its plan                                    | TASK-54          | Round 2                                    |
| Check silent                   | Check: silent                      | This week    | Open the check                                                   | TASK-66          | Spec                                       |
| Storage will fill              | To be proposed by TASK-43          | This week    | Open the share or VM                                             | TASK-43          | Spec                                       |
| Context engine unreachable     | Engine: unreachable                | This week    | Open the engine's Health tab; test the connection                | §7.4 (CE-4)      | Operator (the item); Spec (the group, Q14) |
| Drift                          | Drift: drifted                     | When you can | Review the diff; open a plan                                     | TASK-48, TASK-60 | Round 2                                    |
| Update available, no plan yet  | Update: available                  | When you can | Open a bump plan or pull request                                 | TASK-61          | Round 2                                    |
| Host needs a reboot or patches | To be proposed by TASK-42          | When you can | Open a plan                                                      | TASK-42          | Spec                                       |
| Secret rotation overdue        | To be proposed by TASK-44          | When you can | Open the runbook                                                 | TASK-44          | Spec                                       |
| Unknown device found           | To be proposed by TASK-79          | When you can | Adopt or ignore                                                  | TASK-79          | Spec                                       |

### 6.3 Ranking

Three groups, each a heading with a count: **Cannot wait**, **This week**, **When you can**.
Headings are text. No hue is added for rank.

1. An item's group comes from its kind (the table above).
2. Within a group, the oldest item is first.
3. An item's group does not change by itself as time passes. Whether an item should escalate
   (a certificate at two days left, a plan about to expire) is an open question (§17, Q3).
4. The reason for an item's rank is readable: the evidence view states it in one line, and the
   assistant can read it (`inbox.rank_reason`).

**Grouping by the assistant.** "Group related items" is a view action (§11.9). A group sits
under the heading of its most urgent member, says how many items it holds, and each member
keeps its own rank as a tag. "Undo grouping" is on the page and in the conversation. Grouping is
view state: it writes nothing and does not survive a reload. (Spec.)

### 6.4 Evidence view

The evidence view of an item holds, top to bottom:

1. The item's title, pill, entity link and "since".
2. The **next action** as the primary button, and at most one secondary action.
3. **Evidence rows**: one fact per row, each with its source and its age ("backups:
   archive-example-01, 1 d ago"). A fact past its freshness limit carries the stale-data marker.
4. An optional body that the kind supplies: a chart (the incident's disk use with its forecast),
   a diff (the drift), the grouped events (the incident).
5. An optional note that says what the product cannot do yet.
6. Links to the entity's page and tab, and to the report that lists the same thing across the
   estate.
7. **Snooze**, **Dismiss** and **Ask about this**. "Ask about this" opens the panel with the
   item as the selection.

The evidence view never approves a plan. "Review and approve" opens the plan page.

### 6.5 Snooze and dismiss

Both are writes to infra-plane's own records, not changes to an external system, so neither is
a plan.

- Each needs a reason. Snooze also needs an end time.
- Each is written to the audit log with the operator as actor, the item and the reason.
- A snoozed item returns to its group at the end time. A dismissed item returns if the fact it
  rests on changes. (Spec.)
- Each can be undone: snooze until it ends, dismiss from the "Show" list.
- Done through the assistant, each is a record write that asks first (§11.6), and the audit
  entry and the settled line carry "via assistant".

### 6.6 Quiet panel and sources reporting

Shown when nothing is selected. It answers option B's risk: what is fine must not be invisible.

- **Quiet: checked and not in the inbox.** One line per report: a state pill with a count, one
  sentence ("8 of 11 backup subjects: newest backup verified"), and a link to the report.
- **Sources reporting.** One line per source that feeds the inbox, with a Check pill and the
  age of its last report. A source that is silent is shown as silent with its reason
  ("VM stopped"). The heading line above the list repeats the total ("5 of 6 sources
  reporting").
- A sentence states the ranking rule in plain words.

## 7. Estate

### 7.1 Coverage matrix

Built by TASK-46. The Estate page: every service as a row, eight kinds of cover as columns.

| Column         | Cell shows                                                                                                                                                                               | Family                             | Heading opens             | Source card      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------- | ---------------- |
| Service        | The name, linking to the service page                                                                                                                                                    |                                    |                           | TASK-46          |
| Needs you      | The count of inbox items about the service, linking to the Inbox filtered to it                                                                                                          |                                    |                           | TASK-98          |
| Monitored      | The worst state among the service's checks; a gap when it has none                                                                                                                       | Check; Coverage                    | Health                    | TASK-66          |
| Backed up      | If the subject has a flag among no backup, verification failed, overdue or size drop: the worst, in the order the server sorts by. Otherwise the verification state of the newest backup | Backup flag; Verification (built)  | Backups                   | Built            |
| Restore-tested | If the subject has a flag among restore failed, unproven or proof stale: the worst. Otherwise "passed", inside the age limit (180 days by default)                                       | Backup flag; Restore proof (built) | Backups                   | Built            |
| Expiry         | The nearest expiry of the service's certificates, domains and keys; not applicable when it has none                                                                                      | Expiry; Coverage                   | Expiry                    | TASK-41          |
| Documented     | Covered when a current document in any context engine describes the service; a gap otherwise. Which engine is in **Documented by** (below)                                               | Coverage                           | Hygiene, at Documented by | TASK-46; CE-9    |
| Image-pinned   | Covered when every image is pinned to a version or digest; a gap otherwise                                                                                                               | Coverage                           | Updates                   | TASK-46          |
| Log-capped     | Covered when every container has a log size cap; a gap otherwise                                                                                                                         | Coverage                           | Hygiene                   | TASK-46, TASK-66 |
| In sync        | The service's drift state                                                                                                                                                                | Drift                              | Drift                     | TASK-48          |

- A cell is one compact Signal pill: the icon only, with the label in the accessible name and
  a tooltip. A cell is a link to the tab of the service page that explains it.
- A column whose source is not built yet is absent, not shown empty. The matrix can ship with
  the built columns first. (Spec.)
- With the panel docked, the "Needs you" column folds under the service name.
- A `ui.highlight` and `ui.filter` from the assistant marks cells and filters rows; a "Clear"
  control on the page removes both (§11.9).
- **Narrow: the gaps list.** Below 700 px the matrix is a list of services, each with only its
  gaps as labelled pills, each row opening the service page. A service with no gap shows one
  line, "covered". The list has no ranking and no actions on purpose: the Inbox is the queue.
- The column heading of Documented and Log-capped opens **Hygiene**, and Image-pinned opens
  **Updates**. Round 2 called these guesses; this spec settles them (§7.3). (Spec.)
- **Documented by.** (Operator, TASK-135, taken from option B of that round.) The drill-down
  behind the Documented column: a table of services against context engines. Each cell is the
  count of documents that engine holds about that service, or empty; a last column repeats the
  Documented pill. A service with no document in any engine shows the gap, in words. A service
  documented only in an engine labelled personal is marked, because that cover is one person's
  notes. An engine's column heading opens the engine page (§7.4); a count opens the service's
  Docs tab filtered to that engine.
- Documented by is the "documented" section of the Hygiene report, not a report or a view of
  its own. The Documented heading opens Hygiene at that section. A Documented cell still opens
  the service's Docs tab, as every cell opens a tab; the Docs tab names the engine of each
  document. The hover card that option A of that round drew on the cell is not built. (Spec.)
- Documented by needs to know which service a document is about. That is the same open
  question as where per-service metadata lives (§17, Q6, and Q13).

### 7.2 Entity pages

The frame is built by TASK-97; service pages by TASK-46; each tab's content by the card named.

**Entity header.** A breadcrumb (realm / node / VM / stack), the kind icon, the name in mono,
the entity's top pills, and its actions. An action that changes something is marked "makes a
plan" and opens the plan; an action is never a write on click.

**Tabs.** A tab appears only when the entity has something to show on it. The order is fixed. No
entity shows more than eight tabs; a ninth concern becomes a section of an existing tab. (Spec: the
cap answers option C's risk that entity pages accrete tabs.) Amended by spec 156 (TASK-186, the
declutter decision of 2026-12-16): the row shows the kind's most used tabs and a **More** menu holds
the rest, in the order of the table below.

- Primary tabs: a VM shows Overview, Backups, Snapshots, Changes, Health (More: Resources, Logs,
  Docs); a stack Overview, Changes, Health, Logs (More: Dependencies, Secrets); a service
  Overview, Backups, Health, Changes, Logs (More: Dependencies, Secrets, Routes, DNS records,
  Docs). A node, share, engine or device has five tabs or fewer and no More.
- A hidden primary tab is not replaced from More. With nothing under More, no More control shows.
- When the current tab is under More, the button reads "More: <tab>", carries the active underline
  and `aria-current="page"`. Roving focus (arrows, Home, End) covers the tab links and the More
  button.
- **Attention dot.** A tab carries a small dot, not a pill, only when its flag resolves in the state
  table to the danger or action hue. The dot has the title and screen-reader text "needs
  attention"; a More item with a dot puts a dot on the More button. No tab carries a pill.
- Every tab keeps its address; a tab under More opens by deep link and Back returns to the tab before.
- **VM Overview** (spec 160, TASK-187). The VM's Overview is "What runs here" (one line per stack on
  the VM: state mark, name linking to the stack, the running count in words, its top flag; with none,
  "Nothing is known to run on this VM.") and "Disk" (one line, "used of size", with the growth over
  the disk history when there is enough; it opens to the capacity chart). The State card and the
  "Check this VM" card are gone: the head's brief and Details hold every fact the State card showed.
  The VM's Health tab takes a dot while one of its checks is down or flapping, and its Backups tab
  while it has a backup flag in the action hue (no backup, restore failed, verification failed).

| Tab          | Node | VM  | Stack | Service | Share | Holds                                                                                                                    | Card                               |
| ------------ | ---- | --- | ----- | ------- | ----- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| Overview     | yes  | yes | yes   | yes     | yes   | State, placement, the top facts of each other tab, linked documents, recent changes                                      | TASK-97, TASK-46                   |
| Backups      |      | yes |       | yes     |       | One sentence and two buttons; one list of backups with each restore proof inside it; a footer of closed items (spec 157) | Built; TASK-40                     |
| Snapshots    |      | yes |       |         |       | Snapshots, with safety snapshots apart                                                                                   | Built; TASK-64                     |
| Health       | yes  | yes | yes   | yes     | yes   | Checks, expiries; on a VM also hygiene (patches, reboot, accounts); on a share reachability, mounts and capacity         | TASK-66, TASK-41, TASK-42, TASK-43 |
| Resources    | yes  | yes |       |         |       | Use against allocation over time, right-sizing hints; on a node, power later                                             | TASK-65; TASK-85                   |
| Changes      | yes  | yes | yes   | yes     | yes   | The timeline filtered to the entity; on a stack also deploy history with rollback and the three-way drift view           | TASK-69, TASK-59, TASK-48          |
| Dependencies |      |     | yes   | yes     | yes   | What it needs and what needs it, each with its relation                                                                  | TASK-47                            |
| Logs         | yes  | yes | yes   | yes     |       | The entity's log lines with search and follow; traces later                                                              | TASK-45, TASK-67; TASK-83          |
| Docs         | yes  | yes | yes   | yes     | yes   | Documents, ADRs and runbooks about it; facts that disagree with live state                                               | TASK-46, TASK-48, TASK-77          |
| Secrets      |      |     | yes   | yes     |       | Secret names, age and last rotation. Never a value                                                                       | TASK-44                            |

- A context engine is an entity with its own tab set (Overview, Corpus, Retrieval, Health,
  Changes, Settings), given in §7.4. The cap and the fixed order hold for it too.
- The VM console (TASK-65) is a header action that opens the console at full size, not a tab.
- **Narrow.** Tabs become a menu button that shows the current tab ("Section: Backups"); the
  menu lists the primary tabs, a separator, then the More tabs, each with its dot.
- **"Explain this"** (TASK-46, A7) is not a panel of its own. It is the suggestion "Explain
  <name>" in the assistant panel on the entity's view. Until the panel exists, the Overview tab
  links to Ask with the entity as scope. (Spec.)
- **The stack Overview** (spec 161, TASK-189, the declutter decision of 2026-12-16, round 2). A
  container is one line (name, state, health, uptime) that opens in place to its image, restarts,
  storage and its Restart and Stop buttons, each still a plan at the gate; it is the only kind of
  row that opens to act on something. Volumes and networks are one line ("3 volumes, 2 networks")
  that opens to the two lists. Reconcile is one line that says whether it is on and opens to its
  explanation and switch. A known image update is an item in "Needs you" in the head. The Health
  tab carries a dot when its checks need attention and Changes when drift is found. The node,
  service and share Overviews are unchanged.
- The service page's Overview was drawn for `photos`: state and placement, backup row, health
  checks, dependencies, secret names, linked documents, recent changes.

### 7.3 Reports

A report is one column of the matrix across the estate, at full width. Each is reachable three
ways: its column heading, the command bar under "Reports", and its line in the Quiet panel.

| Report  | Rows                                                                                                                                                                         | Card                    | Note                                                                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| Backups | Backup subjects, as built                                                                                                                                                    | Built; TASK-97 moves it | See below on subjects and services                                                                           |
| Health  | Checks by entity; checks that never fail or never run                                                                                                                        | TASK-66                 | Storage health joins it (TASK-43)                                                                            |
| Expiry  | Certificates, domains, keys and tunnels, soonest first                                                                                                                       | TASK-41                 |                                                                                                              |
| Drift   | Stacks: repo against host against running                                                                                                                                    | TASK-48, TASK-60        |                                                                                                              |
| Updates | Images: current, available, held; unpinned images                                                                                                                            | TASK-61                 | The Update state is "held"; the matrix column stays "Image-pinned"                                           |
| Hygiene | Two sections. Service hygiene: documented (as **Documented by**, services against context engines, §7.1), log-capped. Host hygiene: patches, reboot flags, accounts and keys | TASK-46, TASK-42; CE-9  | (Spec.)                                                                                                      |
| Logs    | A log query across the estate                                                                                                                                                | TASK-67                 | Not a matrix column. Reached from the command bar, the Timeline and "Open full size" on a log block. (Spec.) |

**The subject Backups page (spec 157).** The Backups tab of a VM or service, and the standalone
report page of one subject, show one view. On top, one sentence built from the loaded data says
whether the subject is backed up and how often, when the last backup was and its size, and when a
restore was last proved; missing parts are said plainly and the flags that need attention are said
in words. Beside it are "Run a restore drill" (the main button where drills are configured; it
opens a plan at the gate) and "Back up now" (the main and only button where they are not). Then
one list of backups, newest first: a row is the backup's time and size with a "restore proved" mark
when a proof matches it, and opens in place to where it is stored, its file name, the store's check
and its restore proof with its checks. The newest 10 show; "Show older backups" reveals the rest.
There is no separate restore proofs table: a proof that matches no listed backup shows as a line
under the list. A short footer holds "What a drill checks", "The schedule" and "Record a restore
you did by hand", closed by default; `#restore-proof` and `#drills` open their item. Drills not
configured show as one muted line. (Spec 157; decision task-158 Q3, Q4.)

**Subjects and services.** The built Backups page lists subjects (every VM and every declared
service), so it has more rows than the matrix has services. Opened from the matrix's column
heading, the report is filtered to services, with "All subjects" one click away; opened from
anywhere else it shows all subjects. (Spec; this answers a round-2 finding.)

**The shape of a report.** Decided in TASK-158, phase 5
([record](../../decisions/task-158-declutter-reports.md)); built for Backups by TASK-190 and
shared by the other reports through one frame. A report is one sentence with the count that
matters ("6 of 9 subjects are backed up with a restore proved. 3 need you."), the sources line
folded to "Read 2m ago from 2 sources" with the per-source detail one click away, and two tabs,
**Needs you** and **All**. The page opens on Needs you; with nothing to act on it opens on All and
Needs you says "Nothing needs you." The tab is kept in `?tab=all`. A source that is down is an
alert above the sentence. A row says what is wrong in words, built from the subject's flags, and
opens the subject's own page. A Backups row is the kind as an icon, the subject, its last backup
with its size, and its restore proof; the store's check and the schedule are on the subject's
Backups tab. The coverage matrix is unchanged. (Operator.)

The other five reports take the same shape (TASK-191, spec 159). Each opens with its sentence:
Health "2 of 5 checks are up. 4 need you.", Storage "N of T stores have room.", Drift "N of T
stacks match what is declared.", Hygiene "N of T hosts are tidy.", Expiry "N of T items are not
due soon." Needs you holds what the report's own data names as wrong: Health, checks that are down,
flapping or silent and the findings about checks; Storage, stores that are full, will fill (with
the date) or are read from an instance that is down; Drift, stacks whose declaration, host files or
running state differ, or whose config check found changes or failed; Hygiene, hosts with security
updates, a reboot needed or no good collection; Expiry, items inside their notice window or
expired, and tunnels that are not up. A row is one line and opens the subject's own page (a stack
opens its Changes tab, a host or entity its Health tab); the detail columns of the old tables
leave the report. Hygiene's SSH keys table, Drift's Infrastructure section and Health's host
metrics sit under All. (Operator.)

### 7.4 Context engines

Decided in TASK-135, against the decision record
[`docs/decisions/task-135-context-engines.md`](../../decisions/task-135-context-engines.md). In
this section, and wherever another section cites it, the tag (Operator.) means that record. The
pick is drawn at
[`context-engines/round-1/option-a.html`](../context-engines/round-1/option-a.html); where the
mock-up and this section differ, this section wins. The build cards are in
[`context-engines/CARDS.md`](../context-engines/CARDS.md), labelled CE-1 to CE-9 until the board
gives them ids.

A **context engine** is an external system that answers search and fetch behind the
context-source port (ADR-0015): Akashic through its own adapter, and any server that speaks the
MCP search and fetch convention through the generic `source-mcp` adapter
(`docs/mcp-sources.md`). One configured instance is one engine, so two instances of one adapter
are two engines. Whether infra-plane's built-in sources also get a row is open (§17, Q12).

Four rules hold on every engine screen. (Operator.)

1. **Capabilities drive the page.** A tab, section or action shows only when the engine's
   adapter reports, through `capabilities()`, that it can fill it. Nothing assumes Akashic's
   features. Where a section is absent, one sentence says what the engine does not report and
   what infra-plane can still show from its own records.
2. **Several adapters, several instances.** No screen is laid out for a known set of engines.
3. **Configuration is layered.** A value comes from a file, the environment, the in-app layer or
   a default, and every screen that shows a value shows which (ADR-0043). A secret appears only
   as a reference name, never a value.
4. **Every write is a plan** (ADR-0009). Reload, resync, add, remove, a setting and a secret
   reference each carry the "makes a plan" mark and open the plan page. Nothing writes on click.

**In the tree.** A group **Context engines** sits under the realm, beside the shares. One row
per engine: the engine icon, the name in mono, a small "personal" mark where the engine is
labelled personal, and the engine's top flag. An engine hosted outside the estate still has a
row; the group label says what the rows are. (Operator.)

**The list, `/estate/engines`.** A table of every engine, at full width beside the tree. The
page heading counts engines and adapters and says in one sentence that every question searches
all of them. Its one action is **Add engine** (makes a plan).

| Column              | Cell shows                                                                      | From                      |
| ------------------- | ------------------------------------------------------------------------------- | ------------------------- |
| Engine              | The name in mono, linking to the engine page; a "personal" tag where it applies | Configuration             |
| Adapter             | The adapter's name as a tag                                                     | Configuration             |
| State               | One Engine pill: reachable, slow, unreachable, not searched yet                 | The last search's outcome |
| Last search latency | The time the last search took, or "no answer"                                   | infra-plane's own calls   |
| Versions            | How the engine reports versions: exact, as indexed, or unknown                  | `capabilities()`          |
| Citations, 7 days   | The count, and the share of answers that cited it                               | The per-answer records    |
| Needs you           | The engine's flags other than its state, or "nothing"                           | The Inbox                 |

Below 700 px the table becomes stacked rows, each cell with its column label (§5.6). No column
needs a port change.

**The engine page.** An entity page in the standard frame (§7.2). The header holds the
breadcrumb (Estate / Context engines / the name), the engine icon, the kind label "Context
engine", the name in mono, its pills (the Engine state, the "personal" tag, a Sync flag when
one applies) and its actions: **Reload** (makes a plan; only when the adapter reports reload)
and the assistant's "Ask about" control where §11.1 keeps it. (Operator.)

| Tab       | Shows when                   | Holds                                                                                                              | Needs from the port                     |
| --------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| Overview  | Always                       | Try a search, the engine's facts, one line per other tab, the capabilities table                                   | Nothing new                             |
| Corpus    | The adapter reports a corpus | What the engine indexes: collections with counts, parsers, indexed version and sync state; a resync action per row | `corpus`, `freshness`; `reload` to act  |
| Retrieval | Always                       | How answers use the engine: share, citations, stale and gone, timeouts, latency, most cited, evaluation, misses    | Nothing new                             |
| Health    | Always                       | Reachability over 24 hours from infra-plane's own calls; engine-side numbers when the adapter reports them         | Nothing new; `stats` for engine numbers |
| Changes   | Always                       | The timeline filtered to the engine; captured items when the adapter can take writes                               | Nothing new; `write` for capture        |
| Settings  | Always                       | Every value with its origin, edits as plans, the secret reference, remove or switch off                            | Nothing new                             |

Six tabs at most, two under the cap of §7.2, in this fixed order. A tab can carry a compact flag
pill, as on any entity: Overview when the engine is unreachable, Corpus when a collection is
behind or failed, Changes when a captured item waits. The mock-up drew Corpus on every engine,
with "not reported" and a sample search on a thin one. With Try a search on the Overview that
tab would hold nothing, so it follows §7.2 and is absent; the Overview says so in one line.
(Spec.)

**Overview.** In this order:

1. The unreachable banner, when it applies (see "An unreachable engine" below).
2. **Try a search.** (Operator, taken from option B.) A card with one field and a Search
   button. It runs one query against this engine alone and lists the hits in the engine's own
   order: rank, title and id, version, the engine's score or rank, and a Fetch control that
   shows the fetched text. A status line gives the count and the time taken, and says that in
   an answer these hits are fused with the other engines'. Nothing is recorded as an answer.
   The query runs as the signed-in operator on a path that skips the fan-out; it is not a port
   change. When the engine is unreachable the field is disabled and the card says when the
   engine last answered.
3. **Engine.** A facts card: adapter, what it holds (documents, or documents and structure) with
   the personal tag and "a label only: every question searches it", how it reports versions,
   the last search with its outcome and time, latency (median and 95th percentile over 7 days),
   and **Runs on**: the stack and VM that run it, as links, or "Outside the estate. infra-plane
   sees only its endpoint."
4. **At a glance.** One line per other tab with its top fact and a link to the tab. For an
   engine with no Corpus tab the line reads "This engine does not report its corpus."
5. **What this engine reports.** The capabilities table: one row per capability the port
   defines, a Capability pill (reported, in part, not reported, unknown), and one sentence on
   what it means for this engine. The card's meta line names the adapter and `capabilities()`.
6. When the adapter can take writes: one line with the count of captured items that wait for
   approval, linking to the Inbox.

**Capabilities.** The first three are the port as built (ADR-0015). The rest are new, and each
is optional: an adapter that does not fill one reports that through `capabilities()`, as it
does for versions today, and the page leaves the section out. Adding them changes the port
contract, so a new ADR supersedes ADR-0015 before any is built (CE-5). The names below are this
spec's proposal; the ADR settles them. (Spec.)

| Capability | On the port                     | Status        | Unlocks                                                           | Akashic                        | `source-mcp`                                                              |
| ---------- | ------------------------------- | ------------- | ----------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------- |
| Search     | `search(query, deadline)`       | Built         | Answers draw on the engine                                        | Reported                       | Reported                                                                  |
| Fetch      | `fetch(id, deadline)`           | Built         | Citations can be opened and checked                               | Reported                       | Reported                                                                  |
| Versions   | `currentVersion(ref, deadline)` | Built         | Citations can go stale                                            | In part: as indexed            | Reported when the server gives `updated_at`; otherwise a hash of the text |
| Corpus     | `corpus(deadline)`              | New, optional | The Corpus tab                                                    | `list_repos`, `list_knowledge` | Not reported                                                              |
| Freshness  | Part of what `corpus` returns   | New, optional | Sync state and indexed version per collection; the Sync flag      | The last-parsed time           | Not reported                                                              |
| Reload     | `reload(target, deadline)`      | New, optional | Resync and Reload. Called only from a plan step                   | `reload_data`                  | Not reported                                                              |
| Stats      | `stats(deadline)`               | New, optional | Engine metrics on Health                                          | Its Prometheus `/metrics`      | Not reported                                                              |
| Write      | `write(item, deadline)`         | New, optional | Captured items can be written to it. Called only from a plan step | `add_knowledge`                | Not reported                                                              |

Reading an engine's `/metrics` is a detail of its adapter behind `stats`, not a second port.
Reachability, the last search and everything on Retrieval need no capability: they come from
the calls infra-plane already makes and from its own records.

**Corpus.** Shown when the adapter reports a corpus. For Akashic: a **Repositories** table
(repository, how it syncs, parsers as tags, indexed commit, a Sync pill with the age of the
last sync, entries, and **Resync**, which makes a plan), with **Reload all** (makes a plan) on
the card; a **Knowledge store** card with a count per kind of entry; a **Stored documents**
card. A note says versions are "as indexed". Adding or removing a repository stays an Akashic
command-line action: this page reads, and can ask for a resync. Another adapter that reports a
corpus fills the same table with its own collections; the columns it cannot fill are absent.
(Spec.)

**Retrieval.** The same for every engine, reachable or not, because every number is counted by
infra-plane from the answers it gave. (Operator: this is the part that says whether an engine
earns its place.)

- A **stat row** of six figures: share of answers that cite it, citations, stale, gone,
  timeouts (each over 7 days) and latency (median, with the 95th percentile).
- **Citations over time**: one bar per day for 14 days.
- **Most cited from this engine**: document, version, count, and the newest check of the
  citation as a Citation pill.
- **Evaluation** (TASK-52): the golden cases that expect a citation from this engine, how many
  passed, citation precision, the last run, and a link to answer quality. With no such case,
  an empty state says how to add one.
- **Where it did not help**: questions it was searched for and not cited, with the reason (no
  hit, not in time, not searched: unreachable), the time, and a link to the answer.

This assumes the per-answer record holds the engine of each citation and of each search that
timed out. CE-3 checks that against the store before it builds anything, and adds what is
missing.

**Health.** A **Reachability** card: a strip of 48 half-hours over 24 hours (answered, slow,
failed) with a text equivalent, and one row each for search, fetch and, where versions are
reported, current version, with a pill and the age of the last call. All of it comes from the
searches and fetches infra-plane made. An **Engine metrics** card shows the engine's own
numbers (latency by stage, queue depth) when the adapter reports stats; otherwise it says the
engine does not report metrics and that the figures above are measured from outside. The
engine's Health tab is reachability and engine numbers. The containers and checks of the stack
that runs it are on that stack's Health tab.

**Changes.** The timeline filtered to the engine (§9.1): syncs, applied and pending plans, the
moment it became unreachable, captured items written. When the adapter can take writes, a
**Captured for this engine** table sits above it: item, kind, state (waits for approval,
written) and when. Captured items are seen here and decided in the Inbox; there is no second
place to approve (TASK-53).

**Settings.** One sentence says where this engine's values come from (its entry in the file
named by `IP_MCP_SOURCES_FILE`, or the server's environment for Akashic) and that an edit made
here is kept in an in-app layer over it: the file is never rewritten, and the in-app value wins
until it is reset. Then a table:

| Column     | Holds                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Setting    | Adapter, name, endpoint, token, kind, personal, results kept from one search, own deadline for one call; plus the adapter's own                                                                              |
| Value      | The value in mono. **The endpoint URL is shown.** (Operator, call 1; this changes spec 071 decision D8, which hid it.) The token is a secret reference chip: a name, never a value, here or to the assistant |
| Comes from | An origin tag (file, environment, in app, default, adapter) and where exactly: the file entry and key, the variable name, or what the in-app value replaced                                                  |
| Change     | **Edit**, or **Change the reference** for the token, each making a plan; **Reset to the file** on an in-app value; "Fixed" for what cannot change (adapter, name, kind)                                      |

Below the table, **Remove this engine**. (Operator, call 3.) The plan switches the engine off
in the in-app layer and answers stop searching it. It never deletes a file entry. An engine
configured in the environment (Akashic) cannot be removed: its action reads **Switch off**.
Answers that cited the engine keep their citations, shown as gone. An engine that is switched
off stays in the list, marked off, with **Switch on** (makes a plan). (Spec.)

Settings also holds **Runs on**: the stack or service in the estate that runs this engine,
picked from a list, or none. It is what the Overview's "Runs on" and the stack page's "Serves
knowledge" card read. When the dependency map is built (TASK-47) the link becomes a typed
dependency, "serves knowledge", and shows on both Dependencies tabs. (Spec.)

**Add engine, `/estate/engines/new`.** Four steps on one page. (Operator, call 2 for the token.)

1. **Pick an adapter.** The adapters this build has, each with one line on what it reports.
2. **Fill the adapter's form**, drawn from the adapter's own schema. For `source-mcp`: name,
   endpoint, token, kind, personal, results kept, own deadline, with the limits of
   `docs/mcp-sources.md`. **There is no field for a token.** The token is a picker of secret
   reference names; the secret itself is created where secrets are managed (§12).
3. **Verify with a test search.** A query runs against the server with the secret the reference
   names, and the page lists what answered (search, fetch) and what the adapter reports
   (versions, and the capabilities it does not have). Nothing is saved by running it.
4. **Make a plan.** The plan validates the configuration, resolves the reference, verifies
   again, writes the entry to the in-app layer and reloads the sources with no restart. The
   plan page shows the entry as a diff over the file's entries.

`new` joins the names an engine may not take. (Spec.)

**An unreachable engine.** (Operator, call 4.) When searches of an engine keep failing, the
engine's state is unreachable, it raises one Inbox item (§6.2) and its tree row takes the flag.
Its page opens with a banner: since when, how many searches in a row failed and why, that
answers go on without it and say so on their Sources line, and two controls, **Test the
connection** and a link to its inbox item. Retrieval, Changes and Settings show as usual. What
only the engine could report shows as unknown or last known, never as a guess: the
capabilities table shows "unknown" with the last known value in words. The item closes itself
when a search answers. When the item opens, and when "slow" applies, are open (§17, Q14).

**Akashic twice.** An engine that runs in the estate is also a workload. The stack or service
page that runs it gains one card on its Overview, **Serves knowledge**: the engine's name as a
link, its state, and one sentence on which page holds what. It does not gain a tab. A flag
about the engine shows on the engine; a flag about its containers shows on the stack.

**On an answer.** An engine's name on an answer's Sources line links to the engine page. An
engine that was configured and not searched, or did not answer in time, is named too, under
"Not searched", with the reason. A missing citation is never silent.

**In the matrix.** The Documented column and its drill-down, **Documented by**, are in §7.1.

**The assistant.** The profiles `estate.engines`, `estate.engine` and `estate.engine.add` are in
§11.6.

**Narrow.** The list stacks (above). The engine page's tabs become the menu button of §7.2. The
Settings, Repositories and hits tables stack with their column labels.

**Not designed here.** A page for a second Akashic instance beyond its row; the Akashic
adapter's own Add engine form; an engine conversation in the panel; a plan page per plan kind
(one plan stood in for all). The card that builds each draws it first if its layout is in doubt.

## 8. Plans and approval

### 8.1 The plan page

Built; extended by TASK-86, TASK-47 and TASK-64. The plan card as built (`PlanCard`,
`ApproveGuard`), plus:

- **Blast radius**: the affected entities, each with its relation and what happens to it
  (TASK-47).
- **The raw change**: the diff, the exact command and the raw action as formatted JSON
  (TASK-86, I7). On a plan that is not destructive it is the tab "Exactly what will run"; on a
  destructive plan it stays open in view above the tabs. Every approval reaches it in one click
  (principle 4; TASK-158 Q1, TASK-160).
- **The page order**: the brief (title, state, who proposed it, expiry, one sentence, key facts),
  the buttons of the plan's state, then tabs: Steps, Checks, Exactly what will run, What it
  touches, History. A tab with nothing behind it is hidden; the selected tab is in the URL hash.
  Steps are one line each, in words; only a step opens in place (TASK-160).
- **The snapshot guard**: a risky plan states that its first step is a safety snapshot
  (TASK-64).
- Who proposed it (an actor tag; "via assistant" when the assistant drafted it for the
  operator), and its expiry.
- A destructive plan keeps the amber band, the loss list and the two-step guard, as built.
- Apply is a second step after approve, with the task log streamed (TASK-37 types the stream).
  A plan that is not destructive offers "Approve and run", which makes the two gate calls in
  order, and "Approve only"; an approved plan nothing has applied shows "Approved. Nothing has
  run yet." with Run now (ADR-0130).
- **Progress and output** (TASK-161): a running plan reads "Step 3 of 5 · step · elapsed time". A
  bar is drawn only when the running step's own log reports a percentage; no figure is invented.
  A step opens to its output: the last 10 task-log lines with "Show all N lines", or, for a
  `host.command` plan, stdout, stderr and the exit code from the operator-only
  `GET /api/plans/:id/output` (ADR-0075 decision 7).

### 8.2 Approval in chat

**Operator (decision 6; ADR-0080, ADR-0130; spec 147).** A plan that is not destructive can be
approved, and run, in the plan block in the conversation. A destructive plan can be approved and
run only on the plan page. The block is the plan's brief (§8.1) cut to fit one column, with the
buttons of its state. The same block is what the Inbox's evidence pane, the run page and the
incident page embed.

- **The block**: the brief's plain title and the state pill in its head; the brief's sentence; the
  first three facts, the rest behind "N more facts", which opens in place; the buttons of the
  state; a foot of links into the plan page's tabs ("N steps", "Exactly what will run", "What it
  touches", and "History" once decided) and "Open the plan". A plan made before briefs existed
  shows its target and expected result in the brief's place.
- **Pending**: "Approve and run" (the two gate calls in order), "Approve only" and "Reject",
  with when the plan lapses. Approving sends the plan version the block showed, as the plan page
  does. A plan with an unaccepted warning offers no approval here and says to open the plan page.
- **Approved, not run**: "Approved. Nothing has run yet.", when the approval lapses and Run now.
  Run now runs the plan from the block (Q1 of the phase 2 decision, ADR-0130). If the apply is
  refused, the plan stays approved and the band says why.
- **Running**: "Step n of m: what it is doing" with a bar of the steps done, read again every two
  seconds until the run settles. It keeps running if the page is left.
- **Finished**: the outcome in words, from the plan's outcome message ("Done. The backup restores
  and boots."), and how long it took. A failed run says so and gives the message.
- **Rejected**: who rejected it and when, and that nothing ran. **Expired** reads "Lapsed." and
  **invalid** "No longer valid.", each with its reason and a link to the plan page.
- **Destructive**: the amber band, the sentence "Destructive. Review and approve on the plan
  page", and a link. No approve or run control in any state.
- The raw change is not drawn in the block. "Exactly what will run" opens it on the plan page, one
  click away, and approving does not wait on it; the gate, not the screen, is the enforcement
  point (ADR-0080 decision 3). Blast radius and previews are on the plan page's tabs likewise.
- The model can call `plan_change` and never `apply_change` (TASK-89). The assistant never says
  a plan is safe to approve; the plan view's profile says so in its preamble.

### 8.3 The plans list

Built. It gains the "proposed by" actor tag and a filter by state. Pending plans are also inbox
items, so the list is the record, not the queue.

## 9. Timeline and incidents

### 9.1 Timeline

Built by TASK-69. One list, newest first, of what changed and who or what changed it: commits,
merges, deploys, hypervisor tasks, container restarts, alerts, backup runs, plan events, run
events, board changes.

- **Row**: time (mono, tabular), actor tag, kind icon, a one-line summary, the entity, a link.
  An action the assistant performed for the operator carries the operator's tag with "via
  assistant".
- **Incident group**: the alert and the events an incident holds are one group row that
  expands, with a link to the incident.
- Filters: a time window, entity, kind, actor. A filter set by the assistant shows a "Clear"
  control on the page.
- An entity's Changes tab is the same list filtered to that entity.
- Each feature slice adds its own event kinds; the first build ships the kinds that exist.

### 9.2 Incidents

Built by TASK-70, on alerts from TASK-68.

- An open incident is an inbox item under Cannot wait. Its evidence view shows the alert, the
  grouped events and the chart that explains it.
- The incident page (spec 165, TASK-158 phase 7) is a brief, the plan that would fix it, and four
  tabs. The brief: the title, the Incident pill and severity, one sentence on where it stands,
  three facts (Touches, Since, Now) and the buttons of the state. Under it, a linked plan waiting
  for approval or approved and not run is the plan block of §8.2 (a destructive plan has no approve
  or run control there and links to its page). Tabs, opening on What happened: **What happened**
  (the events in order, the notes as entries, the form to add a note under the list), **Evidence**
  (the rows, and "Change what belongs to this incident" for the members), **Plans** (each linked
  plan as a line, the form to link one) and **Postmortem** (the draft and its filing).
- **Acknowledge** is a record write: on the page it is a button with an optional note; through
  the assistant it asks first.
- There is no incidents list page. Open incidents are in the Inbox; all incidents are the
  Timeline filtered by kind. (Spec.)

## 10. Agents and runs

Built by TASK-54 and TASK-56.

- **Agents page.** Runs, newest first, each with its Run pill, its agent's actor tag, what it
  was asked and how many tool calls it has made. Sections for Schedules (TASK-38), Runbooks
  (TASK-77) and Reports, the artifacts agents wrote, such as the weekly digest (TASK-58). A link
  to Agent keys.
- **Run page.** The question, the Run pill, the hypotheses with their state, every tool call as
  a tool row (capability id, arguments, time, result summary, raw result), the runbook it
  loaded, and its proposed plan with a link to the plan page. A run paused in input-required
  says what it waits on. Replying to the agent stays on the run page.
- A run waiting for input is an inbox item under This week.
- Agent-authored pull requests (TASK-57) are rows on the run page and on the Timeline. Review
  happens in the forge; a pull request is not an inbox item. (Spec.)
- **Starting a run from the assistant** keeps its own mark, "starts a run". (Operator, decision
  7: as drawn for now; the operator evaluates it live.) It is a record write with its own mark
  (ADR-0116; §17, Q1).

## 11. The assistant panel

The container is built by TASK-99. What fills it is built by TASK-91 to TASK-95. Everything
tagged TASK-89 in this section follows the capabilities proposal and is binding only once
TASK-89 ratifies it.

The panel is the Ask conversation in a narrower column: the built Conversation, Message and
Prompt Input patterns, citation chips and the sources line. It is not a second chatbot.

### 11.1 Opening

Four ways in, all opening the same panel with the current view as context:

1. The **Assistant** button in the header.
2. **Ctrl or Cmd+J**, which also closes it.
3. An **"Ask about this"** control. It appears only where it adds a selection the button would
   not: an inbox item, a matrix cell, a tab. (Spec; this answers the round-2 finding that every
   page had two identical ways in.)
4. A question typed in the **command bar**.

On open, focus moves to the prompt field. On close, it returns to the control that opened it.

On the Ask screen the panel is not offered: that screen is the conversation at full width. The
button stays in place, disabled, and says why in its accessible description.

### 11.2 Docked and overlay

**Operator (decision 9).** Docked by default, with a toggle in the product to switch the panel
to overlay.

| Mode    | Layout                                                                                                                                            | On navigation                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Docked  | Pushes the page; about 420 px. Under 1600 px the estate tree is hidden behind the Tree button (Orchestrator). Under 1000 px it lies over the page | Stays open. The context follows the page      |
| Overlay | Floats over the right of the page with a shadow and no scrim                                                                                      | Closes. Reopening shows the same conversation |

- The toggle is a button in the panel header, labelled with the current mode, "Docked" or
  "Overlay"; its accessible name says the mode and what it switches to. The choice holds across
  pages. It is also in Settings, and is kept per operator, the way the theme choice is. (Spec.)
- Under 1000 px there is no mode to choose: the panel lies over the page and stays open across
  pages, and the toggle is hidden.
- On narrow screens both are the same sheet (§11.12).

### 11.3 Panel header and the context bar

The header: the title "Assistant", **New conversation**, **Open in Ask**, the docked or overlay
toggle (§11.2), and Close.

**Operator (required change).** Under the header, a one-line **context bar** stays pinned
between the header and the conversation while the conversation scrolls.

- It is a single disclosure button: the view's icon, the view's name and the tool count, "photos
  · Backups tab", "14 tools". The count is the view's tools plus the base set. A selection with
  its own profile is named after its view: "Inbox · the incident".
- Expanded, it shows the **"Tools here"** list: the view's tools first, then the base set, each
  with its effect mark, and the plan kinds the view may propose listed on `plan_change`. It
  collapses again, also on Escape; it is collapsed by default.
- The expanded list is no taller than 240 px or 32 percent of the window's height, whichever is
  less, and scrolls inside itself. Opening or closing it does not move a reader who is at the
  end of the conversation away from the end.
- When the page changes, the bar's text changes in place, and the bar flashes briefly; the flash
  is left out under reduced motion. Because the bar is always in view, the change is never out
  of sight.
- The change is announced politely to assistive technology, once the conversation has a turn:
  "Now looking at photos · Backups tab. 14 tools here."
- The expanded list ends with the profile's id, its tool count beside the limit of a turn
  (§11.6), and the context that is sent, which is ids only. Its last line is "Leave this view
  out" (§11.5).
- The operator rejected pinning the whole "Tools here" box, and rejected clearing the chat on
  navigation. Do not build either.

### 11.4 The conversation and the "Now looking at" card

**Operator (required change).**

- The conversation is never cleared by navigation.
- On a page change, the conversation gains a **"Now looking at" card at the bottom**, where the
  reader is. It names the new view and carries that view's suggested prompts as suggestion
  chips.
- The suggestions also sit above the prompt field while the conversation is at its end.

Details the record leaves to the spec, as the confirmed mock-up draws them (Spec):

- The card is the last item of the conversation whenever the current view's profile differs
  from the profile of the last turn. A change of selection inside one profile adds no card.
- If the operator moves through several pages without asking anything, there is one card, for
  the page the operator is on; cards do not stack. Going back to the view of the last turn
  removes it.
- Once the operator asks something, the card is gone and the history keeps a one-line marker
  before the new turn: "Now looking at: photos, Backups tab".
- An empty conversation has no "Now looking at" card. It opens with a **"Here I can"** card
  holding the current view's suggested prompts; that is the panel's empty state.
- **Scroll rule.** On a page change, a reader within 24 px of the end is kept at the end, with
  the card in view; a card taller than the space shows from its heading. A reader who has
  scrolled up is not moved.
- **Suggestions above the prompt field.** Once the conversation has a turn, one slot of fixed
  height sits above the prompt field, so that what it holds never moves the conversation. With
  the reader at the end, it holds the view's prompts as one row that scrolls sideways. With the
  reader scrolled up, it holds **"Jump to the end"**. It is left out while the card is the last
  item and in view, so the prompts are not shown twice, and while an answer is streaming.
- The page change is announced by the context bar's live region (§11.3), not by the card.
- In overlay mode there is no page change while the panel is open; the card appears when the
  panel is reopened on a different view.
- Each turn stores the profile id and the context it was asked with, so a conversation read
  later on the Ask screen shows where each question was asked.

### 11.5 Context chips

**TASK-89, as the confirmed mock-up draws it.** The context bar is the one place the view is
named (§11.3). The prompt field holds a chip only for a selection ("item: Disk pressure on
vm-example-03"), and that chip can be removed.

- **"Leave this view out"** is the last line of the expanded context bar. When it is used, the
  prompt field shows a dashed chip, "whole realm, not this view", with a control that sends the
  view again; the bar's line then offers "Send this view again". The view's tools stay. The
  choice lasts until the next page change.
- This departs from the capabilities proposal, which shows the view as a removable chip in the
  prompt field. TASK-89 mirrors it or overrules it (§17, Q11).
- Context is ids, never facts. The server reads the facts again through ports.
- The bar and the selection chip follow the page while the panel is docked.

### 11.6 Assist profiles

**TASK-89; operator decision 2: a profile prioritises reads and restricts writes to the view.**
Each view exports one profile: id, context schema, tools, intents, suggestions, preamble
(TASK-94). The panel reads the profile of the deepest matched route.

- Every profile includes the base set: knowledge search and fetch, get entity, history events,
  `show`, and `ui.navigate`.
- A view's record writes and plan kinds are only those that fit the view.
- A turn sees at most about fifteen tools. A profile may hold more: the Inbox profile as drawn
  has 17, and the context bar counts the profile's tools (§18).
- A view with no profile gets the base set, and the context bar says "base tools".

The profiles drawn, as the starting set. Tool names are capability ids from the mock-up fixture
and are illustrative until TASK-90 defines the registry.

| View (profile id)                               | Puts first                                                                                                    | May write (record; plan kinds)                                                                                                                                    | UI intents                        | Suggestions drawn                                                                                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inbox (`inbox`)                                 | Inbox list, rank reason, plan read                                                                            | Snooze, dismiss, label; backup run                                                                                                                                | Select, filter, group, sort       | Summarise what cannot wait; Group related items; Snooze the drift item until Monday; Show the deploy plan here; Draft plans for the two backup items                                                        |
| Inbox item (`inbox.item`)                       | Reads that fit the item's kind (metrics, logs, alerts)                                                        | Acknowledge, label; the kind's plan                                                                                                                               | Select, navigate                  | Why is vm-example-03 short on disk?; What changed before the alert?; Draft a plan to prune the wiki logs                                                                                                    |
| Coverage (`estate.coverage`)                    | Coverage cells, backup subjects, checks                                                                       | Backup run                                                                                                                                                        | Highlight, filter, sort, navigate | Where are the gaps in Restore-tested?; Compare wiki with dns; Draft plans to close the backup gaps                                                                                                          |
| Entity page (`estate.service` and one per kind) | Backups, proofs, checks, logs, snapshots                                                                      | Starts a run; the entity's plan kinds                                                                                                                             | Navigate (tabs), select           | Explain photos; Why is it slow?; Show the last 5 backups                                                                                                                                                    |
| Report (`estate.report.<name>`)                 | The report's reads                                                                                            | The report's plan kinds                                                                                                                                           | Filter, sort, navigate            | Which subjects have no passed restore proof?                                                                                                                                                                |
| Context engines list (`estate.engines`)         | Engine list, per-answer citation counts, last search outcomes                                                 | Add engine (plan)                                                                                                                                                 | Filter, sort, navigate            | Which engine do answers lean on most?; Compare akashic with open-brain on stale citations; Why was team-wiki not searched today?; Only show engines that need me; Add an engine                             |
| Context engine (`estate.engine`), on every tab  | Search of this engine alone, its citations and misses, its capabilities; corpus and sync state where reported | The engine's plan kinds: a setting, a secret reference by name, switch off or remove; resync and reload where reported; a captured item where writes are reported | Navigate (tabs), select, filter   | Search only akashic for vm-example-03; Why didn't you cite akashic for the wiki backup question?; Which repositories are behind, and what is missing?; Show the stale citations here; Resync the infra repo |
| Add engine (`estate.engine.add`)                | The adapter's schema, the test search's result                                                                | None. It fills the form on the page; the page's button makes the plan                                                                                             | Fill (the form), navigate         | Explain the source-mcp fields; What does the test search prove?; Fill the form for a server at notes.example.internal                                                                                       |
| Plan (`plans.plan`)                             | Plan read, dependencies, image history                                                                        | None. On a plan page the assistant reads only                                                                                                                     | Navigate                          | Explain this diff; What breaks if this fails?; Has this image been deployed before?                                                                                                                         |
| Timeline (`timeline`)                           | History events, log query                                                                                     | Label                                                                                                                                                             | Filter, select, navigate          | What changed before the disk alert?; Only show vm-example-03                                                                                                                                                |
| Agent run (`agents.run`)                        | Run read, run tool calls, log query                                                                           | None. Replying to the agent stays on the run page                                                                                                                 | Select, navigate                  | Summarise the run so far; Why hypothesis 2 was ruled out                                                                                                                                                    |

A profile can state a limit in one sentence, which the panel shows when it applies. Drawn: "Only
the operator records a restore proof. The assistant can open the form; it cannot fill it in"
(spec 030).

The engine profiles follow the capability rule of §7.4: a tool or suggestion that needs a
capability is in the profile only when the engine's adapter reports it. As drawn, Akashic's page
had six suggestions and a thin engine's four. Each engine profile states its limit. Drawn: "This
engine reports search and fetch only. The assistant cannot list its corpus, resync it or write to
it"; "Adding or removing a repository stays an Akashic command-line action. The assistant can
ask for a resync, as a plan"; on an unreachable engine, "Searches of it fail; questions about its
record in infra-plane still work"; and on every engine screen, "The assistant can name a secret
reference. It never sees, sets or shows a token, and never asks for one in chat." The Coverage
profile gains "Which engine documents wiki?" and "Which services have no document in any
engine?". (Operator for the set as drawn; Spec for the profile ids.)

Views not drawn (node, VM, stack, share, incident, plans list, agents list, the admin pages)
get a profile from the card that builds the view. (Spec.)

### 11.7 Effect classes and their marks

**TASK-89.** A capability has one effect class. A suggestion chip, a row of "Tools here" and a
tool row each show the class's mark.

| Class    | Touches                          | Mark           | Before it runs                                                        |
| -------- | -------------------------------- | -------------- | --------------------------------------------------------------------- |
| `read`   | Nothing                          | No mark        | Nothing                                                               |
| `ui`     | The operator's current page only | "this view"    | Nothing; it runs in the browser and can be undone on the page         |
| `record` | infra-plane's own records        | "asks first"   | One confirmation in chat, listing every record (Operator, decision 1) |
| `change` | An external system               | "makes a plan" | A plan; approve; apply (ADR-0009)                                     |
| `record` | Starts an agent run              | "starts a run" | One confirm in chat, like a record; its own mark (ADR-0116)           |

A turn can read and then act on the view. A suggestion carries the mark of the **strongest
effect its turn will have**, in the order read, ui, record, change. (Spec: the round found this
rule was missing from the proposal; TASK-89 should adopt or replace it.)

### 11.8 Record confirmation

**Operator (decision 1): one confirm in chat, listing every record.**

A record write (snooze, dismiss, label, acknowledge) shows a **Confirmation** in the
conversation:

1. What will be written, as one bold question ("Snooze 1 inbox item until Monday 09:00?"), with
   the "asks first" mark.
2. Every record touched, as plain rows, one per line, each with its pill and id.
3. One line saying that the record is infra-plane's own, so there is no plan.
4. On one line: a reason field, which is kept in the audit log, then Confirm and Cancel. Confirm
   is disabled until a reason is given where the write needs one, and a line of text says so.

After Confirm, the block becomes one settled line: the operator's actor tag, "via assistant",
what was written, and an inline **Undo** while it can be undone. After Cancel: "Cancelled.
Nothing was written." After Undo, the line says the write was undone and that both writes are in
the audit log.

**Orchestrator (call 1).** A confirmation and a plan block must not look alike. The
confirmation is a compact inline block with no card frame and no band: as drawn, it has no
border and no fill either, and reads as part of the answer. Only a plan uses the plan card.

### 11.9 UI intents

**TASK-89.** A `ui` intent acts on the page and writes nothing: `ui.select`, `ui.filter`,
`ui.highlight`, `ui.navigate`, and group and sort where the view declares them.

- After an intent, the conversation shows a **view action line** ("View changed. The inbox is
  grouped by related entity, under the rank headings") with its undo.
- The page shows its own undo control ("Undo grouping", "Clear"), so the change can be reversed
  with the panel closed.
- Drawn: the Inbox grouped; the matrix highlighted and filtered for gaps in Restore-tested; the
  service page switched to the Backups tab; the Timeline filtered to one VM.
- `ui.navigate` may switch a tab or open a page. In docked mode the panel stays open and the
  conversation gains the "Now looking at" card.
- An intent never fills in a form for the operator. It may open one.

### 11.10 Tool calls and cited tool results

**TASK-89.**

- Each turn lists its tool calls as a **steps** line, folded to one line ("3 tool calls") and
  expandable into tool rows: number, effect mark, capability id, arguments, time, result
  summary, raw result.
- A sentence that rests on a tool result carries a citation chip. Its card names the
  capability, the target and the age ("hypervisor.vm_status, vm-example-03, 20 s ago"). The
  card's behaviour is the built one (spec 019).
- The sources line under an answer lists live sources beside documents.
- A capability returns the names and states of secrets, never values. A request for a value is
  refused, in the red the refusal state already uses.
- Loop limits proposed: eight tool calls a turn, inside the existing 120 s deadline.

### 11.11 Display blocks

**TASK-89; operator decision 4: diagrams are structured graphs.** The model picks the shape of
a block. The data comes from a tool result by its handle; the model never writes a row or a
point.

Every block has: a caption, the handle's source as a citation, a one-column layout that works
at panel width, **"Open full size"** where a page shows the same data, and a cap line when the
result was cut.

| Kind       | Shows                                                                          | Limit                                                                    | Phase | Card    |
| ---------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ----- | ------- |
| `table`    | Rows with typed columns; states as pills                                       | 200 rows                                                                 | 1     | TASK-92 |
| `entity`   | One VM, service, share or disk; two make a comparison                          | One entity a block                                                       | 1     | TASK-92 |
| `log`      | Timestamped lines in a scrolling well                                          | 500 lines                                                                | 1     | TASK-92 |
| `plan`     | The plan's brief in one column, with the buttons of its state (§8.2)           | One plan a block                                                         | 1     | TASK-93 |
| `steps`    | The tool calls of a turn                                                       | Eight calls a turn                                                       | 1     | TASK-92 |
| `chart`    | A time series or a comparison                                                  | Two series and a threshold; the data also as a table behind a disclosure | 2     | TASK-95 |
| `diff`     | A unified diff, in the Diff view                                               | Folded past a screen; "Open full size"                                   | 2     | TASK-95 |
| `diagram`  | A structured graph of entities with their state as pills, laid out by the page | Not model-written text                                                   | 2     | TASK-95 |
| `stat`     | Headline numbers, each also in a cited sentence                                | Four numbers                                                             | 2     | TASK-95 |
| `timeline` | Events on a time axis                                                          | To design                                                                | 3     | TASK-69 |

- The cap line names both numbers and where the rest is: "Showing 200 of 1,240 rows. Open the
  full page with this filter."
- An unknown kind renders its text fallback.
- A pass-through tool's result (TASK-102) renders as a table or text only.
- Blocks obey Signal: one series colour, the threshold in neutral, states as pills, no red or
  amber for decoration.

**More than one plan in a turn.** (Spec; answers a round-2 finding.) The first plan a turn
drafts renders as the full plan block. Each further plan renders as a one-line plan row (id,
title, target, state, "Open"), which expands in place to the full block. A destructive plan
always renders compact: the band, the title, the target, the first line of what is lost, and
the link to the plan page. Its loss list is read on the plan page, where the decision is.

### 11.12 Narrow screens

Below 700 px the panel is a full-height sheet, the same for docked and overlay.

- The sheet has a **minimise** control. Minimised, it is a bar above the tab bar ("Assistant ·
  Inbox") and the page is visible.
- A view action minimises the sheet by itself, and the bar says what changed, with "Undo".
- "Open full size" and navigation minimise the sheet, so they lead somewhere visible.
- Tapping the bar restores the sheet with the conversation where it was.
- While the bar is up, the screen carries three bars: the top bar, the assistant's bar and the
  tab bar. That cost is accepted. The bar shows only while a conversation has turns; an empty
  panel closes fully. (Spec.)

### 11.13 Continuity with the Ask screen

- A panel conversation is an ordinary conversation. **Open in Ask** opens it on the Ask screen
  (the History rail, as built), where the rail lists it with the context it began in.
- **New conversation** in the panel starts another; the old one stays in the History rail.
- The Ask screen gains what the panel has, as each card lands: tool rows, display blocks,
  confirmations, plan blocks. TASK-92's first acceptance criterion places the blocks on Ask
  first.
- On Ask there is no page beside the conversation, so `ui` intents other than `ui.navigate` are
  not offered, and the context is "whole realm" unless the conversation carries one.

### 11.14 Panel states

Closed; open and empty (the "Here I can" card with suggestions); streaming (the built
stream behaviour: follow only while the reader is at the bottom); answered with citations;
answered with a display block; awaiting a confirmation; a plan block awaiting approval; a
settled line; a refusal; abstain, as built; the model unavailable, with the page still usable
and the reason in text; a model without tool calling, which answers by retrieve-then-answer and
whose context bar says tools are not available.

### 11.15 Safety and audit

**TASK-89**, on ADR-0009 and the built audit log.

- A chat tool call runs as the signed-in operator and is audited with `via: assistant`, the
  conversation id and the turn id. In the UI that is the operator's actor tag followed by "via
  assistant": on the settled line, on the Timeline row, on the plan's "proposed by", and on the
  Audit row.
- Tool output, log lines, document content and pass-through results are untrusted data. No tool
  result can change the tool set in the middle of a turn.
- Secrets: names and states only; outputs pass redaction before they reach the model or the
  stream.
- The assistant cannot approve for the operator, cannot apply, and cannot record a restore
  proof. Approval in chat is the operator's own click on a control the guard has enabled.
- **Pass-through MCP tools** arrive only after the auth gateway. (Operator, decision 5.) They
  are carded as TASK-102, which depends on TASK-73, so the plan carries it.

## 12. Admin pages and the household view

| Page             | Holds                                                                                                                                                                                                                             | Card                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Audit            | The hash-chained log as built; "via assistant" on rows; export as OpenTelemetry spans                                                                                                                                             | Built; TASK-86                 |
| Policy           | Who or what may run which action on which resource; who may approve; later, rules for autonomy                                                                                                                                    | TASK-71; TASK-78               |
| Secrets          | Every secret's name, where it is referenced, age and last rotation; the broker's state. No values                                                                                                                                 | TASK-44; TASK-72               |
| Agent keys       | Keys as built; the tool set each key carries. A section of Settings, under Access (spec 163); `/agent-keys` leads there                                                                                                           | Built; TASK-90                 |
| Settings         | Panel mode; a link to Context engines in the Estate (§7.4); answer quality; storage adapters and instances; agent runtimes; models; notification routing; MCP servers behind the gateway; adapters; the realm manifest, read-only | TASK-97, then each card in §14 |
| Household status | A separate page in a minimal shell with no top bar: the services a person uses, each up or not, and why something is slow, in plain words                                                                                         | TASK-84                        |

**Context engines are not in Settings.** (Operator, TASK-135.) TASK-96 placed "sources and
engines" here; TASK-135 moved them to the Estate (§7.4), where each engine has a page and its
own Settings tab. The built Sources section of the Settings page is retired: in its place one
line, "Context engines are in the Estate", links to `/estate/engines`. Nothing about an engine is
edited on the Settings page. The read behind the old section (`GET /api/settings/sources`)
stays until the engines list has its own. (Spec.)

**Storage adapters.** (Operator, decision 3.) The Storage port must allow several adapters and
several instances of one adapter. In the UI that means a share names the storage instance it
belongs to, the tree groups shares by instance when there is more than one, and Settings lists
each configured instance with its adapter and its last report.

## 13. Accessibility

Every screen inherits these. A feature spec restates only what it adds.

1. **WCAG 2.2 AA.** Text contrast 4.5:1, graphics and focus indicators 3:1, in both themes,
   enforced by the token check for every declared pair.
2. **Nothing by hue alone.** Every state is an icon plus a label. A compact pill (a matrix
   cell, a tree flag) carries its label in the accessible name and a tooltip. A chart's series
   differ by dash as well as colour, are labelled at their ends, and the data is available as a
   table.
3. **Keyboard.** Every action is reachable and operable by keyboard, with visible focus. Skip
   to content is first. Tabs, the tree, menus, the command bar and dialogs follow the WAI-ARIA
   patterns for their roles. Shortcuts (Ctrl or Cmd+K, Ctrl or Cmd+J, Ctrl or Cmd+Enter) have a
   visible control that does the same thing.
4. **Focus is managed.** Opening the panel, a drawer, the command bar or a pushed page moves
   focus into it; closing returns focus to the opener. A docked panel is a complementary
   landmark, not a modal. The narrow sheet, the tree drawer and the command bar are modal.
5. **Live regions are scoped.** A streaming answer is not a live region as a whole (the built
   rule). Announced politely: a new "Now looking at" card, a view action line, a settled line,
   an inbox count change. Announced assertively: nothing.
6. **Counts are text**, with a name that says what is counted.
7. **Targets** are at least 24 by 24 CSS px; on narrow screens primary actions are at least 44
   px tall.
8. **Reflow.** Every screen works at 390 px wide without sideways scrolling of the page. A log
   or a diff may scroll sideways inside its own well, and is focusable so the keyboard can
   scroll it.
9. **Motion.** Panel and drawer transitions respect `prefers-reduced-motion`. Nothing flashes.
10. **Disabled controls say why** in text beside them ("Open the raw change to enable
    Approve"), not only by looking disabled.
11. **Time and numbers.** Relative times ("20 s ago") carry the absolute time in a `title` and
    in the accessible name. Mono text uses tabular numerals.
12. **Destructive actions** keep the built two-step guard, and the amber band is paired with
    the word "Destructive".

## 14. Screen inventory

Every screen, tab, report and panel state, with the cards that build it and the milestone. A
card with no screen of its own is listed with the screen it changes. Milestones: m-0 Lifecycle
and backups; m-1 Inventory and topology; m-2 Knowledge; m-3 Agents and automation; m-4 Deploy
and desired state; m-5 Observability and incidents; m-6 Security and platform; m-7 Speculative
and far.

### 14.1 Shell

| Screen or part                                                  | Cards                                                   | Milestone |
| --------------------------------------------------------------- | ------------------------------------------------------- | --------- |
| Header, top bar, user menu, tab bar, route map                  | TASK-97                                                 | m-1       |
| Estate tree and its drawer                                      | TASK-97; levels from TASK-45, TASK-43, TASK-81, TASK-79 | m-1       |
| Entity page frame: entity header, tabs, narrow tab menu         | TASK-97                                                 | m-1       |
| Command bar                                                     | TASK-100                                                | m-1       |
| Shared Signal additions: rule changes, Diff view, count as text | TASK-101                                                | m-1       |

### 14.2 Inbox

| Screen or part                                                                             | Cards            | Milestone |
| ------------------------------------------------------------------------------------------ | ---------------- | --------- |
| Inbox list, rank groups, evidence view, snooze and dismiss, Quiet panel, sources reporting | TASK-98          | m-1       |
| Item kinds: pending plan; backup flags                                                     | TASK-98          | m-1       |
| Item kind: restore drill proof and the "schedule a drill" action                           | TASK-40          | m-0       |
| Item kinds: expiring, expired                                                              | TASK-41          | m-0       |
| Item kind: host needs patches or a reboot                                                  | TASK-42          | m-0       |
| Item kind: storage will fill; share unreachable (as a check)                               | TASK-43          | m-0       |
| Item kind: context engine unreachable                                                      | CE-4             | m-2       |
| Item kind: secret rotation overdue                                                         | TASK-44          | m-0       |
| Item kind: drift                                                                           | TASK-48, TASK-60 | m-1, m-4  |
| Item kind: update available; the update as evidence of a deploy item                       | TASK-61          | m-4       |
| Item kinds: check down, check silent                                                       | TASK-66          | m-5       |
| Alert intake that feeds items; notification routing in Settings                            | TASK-68          | m-5       |
| Item kind: open incident, with its evidence                                                | TASK-70          | m-5       |
| Item kind: agent run waiting                                                               | TASK-54, TASK-56 | m-3       |
| Item kind: unknown device                                                                  | TASK-79          | m-1       |

### 14.3 Estate

| Screen or part                                                                                                                                                                          | Cards                       | Milestone |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------- |
| Estate page before the matrix: nodes and VMs (today's Inventory)                                                                                                                        | TASK-97                     | m-1       |
| Coverage matrix and the narrow gaps list                                                                                                                                                | TASK-46                     | m-1       |
| Node page                                                                                                                                                                               | TASK-97; TASK-81 (clusters) | m-1; m-7  |
| VM page (built), in the entity frame                                                                                                                                                    | TASK-97                     | m-1       |
| VM: "New VM" form on the node page, ending in a plan                                                                                                                                    | TASK-63                     | m-4       |
| VM: Snapshots tab, safety snapshots apart; snapshot delete                                                                                                                              | TASK-64                     | m-4       |
| VM: Resources tab; console action; disk expansion                                                                                                                                       | TASK-65                     | m-4       |
| VM and node: hygiene section of the Health tab                                                                                                                                          | TASK-42                     | m-0       |
| Stack page; containers as one-line rows, volumes and networks and Reconcile as one line each                                                                                            | TASK-45                     | m-1       |
| Stack: Deploy action; deploy history with rollback on Changes                                                                                                                           | TASK-59                     | m-4       |
| Stack: preview environment on Changes                                                                                                                                                   | TASK-82                     | m-7       |
| Service page and its Overview; "Explain" suggestion                                                                                                                                     | TASK-46                     | m-1       |
| Share page; storage instances                                                                                                                                                           | TASK-43                     | m-0       |
| Context engines: tree group, the list, engine page frame and Overview with the capabilities table; "Serves knowledge" card on the stack that runs an engine; Settings > Sources retired | CE-1                        | m-2       |
| Engine: Try a search on the Overview                                                                                                                                                    | CE-2                        | m-2       |
| Engine tab: Retrieval                                                                                                                                                                   | CE-3; TASK-52 (evaluation)  | m-2       |
| Engine tabs: Health (reachability) and Changes; the unreachable banner and tree flag                                                                                                    | CE-4                        | m-2       |
| The context-source port's new optional capabilities (no screen): the ADR that supersedes ADR-0015                                                                                       | CE-5                        | m-2       |
| Engine tab: Settings, with origins, edits as plans, the secret reference picker, switch off and remove, Runs on                                                                         | CE-6                        | m-2       |
| Add engine                                                                                                                                                                              | CE-7                        | m-2       |
| Engine tab: Corpus; Resync and Reload; engine metrics on Health                                                                                                                         | CE-8                        | m-2       |
| Report: Hygiene, the Documented by section                                                                                                                                              | CE-9                        | m-2       |
| Tab: Backups (the built subject page)                                                                                                                                                   | TASK-97; drills TASK-40     | m-1; m-0  |
| Tab: Health (checks)                                                                                                                                                                    | TASK-66                     | m-5       |
| Tab: Health (expiries)                                                                                                                                                                  | TASK-41                     | m-0       |
| Tab: Changes (the entity's timeline)                                                                                                                                                    | TASK-69                     | m-5       |
| Tab: Changes (three-way drift view)                                                                                                                                                     | TASK-48                     | m-1       |
| Tab: Dependencies; blast radius list                                                                                                                                                    | TASK-47                     | m-1       |
| Tab: Logs (container logs on demand)                                                                                                                                                    | TASK-45                     | m-1       |
| Tab: Logs (central store, search); Logs report                                                                                                                                          | TASK-67                     | m-5       |
| Tab: Logs (traces beside logs)                                                                                                                                                          | TASK-83                     | m-7       |
| Tab: Docs; documents that disagree with live state                                                                                                                                      | TASK-46, TASK-48            | m-1       |
| Tab: Secrets                                                                                                                                                                            | TASK-44                     | m-0       |
| Routes and DNS records as rows on the proxy and DNS service pages, with a diff preview plan                                                                                             | TASK-62                     | m-4       |
| Node: power and cost on Resources; a Cost report                                                                                                                                        | TASK-85                     | m-7       |
| Report: Backups                                                                                                                                                                         | Built; TASK-97              | m-1       |
| Report: Health                                                                                                                                                                          | TASK-66; TASK-43            | m-5; m-0  |
| Report: Expiry                                                                                                                                                                          | TASK-41                     | m-0       |
| Report: Drift                                                                                                                                                                           | TASK-48, TASK-60            | m-1, m-4  |
| Report: Updates                                                                                                                                                                         | TASK-61                     | m-4       |
| Report: Hygiene                                                                                                                                                                         | TASK-46, TASK-42            | m-1, m-0  |
| Map: dependency and topology view                                                                                                                                                       | TASK-47                     | m-1       |
| Map: documents and entities as a graph                                                                                                                                                  | TASK-80                     | m-2       |

### 14.4 Plans, timeline, incidents, agents

| Screen or part                                               | Cards            | Milestone |
| ------------------------------------------------------------ | ---------------- | --------- |
| Plans list (built)                                           | TASK-97 (frame)  | m-1       |
| Plan page: raw change (a tab; in view if destructive)        | TASK-86          | m-6       |
| Plan page: blast radius                                      | TASK-47          | m-1       |
| Plan page: snapshot guard                                    | TASK-64          | m-4       |
| Plan page: typed task-log stream                             | TASK-37          | none      |
| Plan page: streamed runner events on apply                   | TASK-59          | m-4       |
| Plan page: "credentials issued at apply" line                | TASK-72          | m-6       |
| Timeline                                                     | TASK-69          | m-5       |
| Incident page; postmortem draft link                         | TASK-70          | m-5       |
| Agents page: runs                                            | TASK-54          | m-3       |
| Agents page: schedules                                       | TASK-38          | m-3       |
| Agents page: runbooks; runbook page                          | TASK-77          | m-3       |
| Agents page: reports (the weekly digest)                     | TASK-58          | m-3       |
| Run page: hypotheses, tool rows, runbook, proposed plan      | TASK-56          | m-3       |
| Run page and Timeline: agent pull requests                   | TASK-57          | m-3       |
| Run page: hand-offs between agents; autonomy rules on Policy | TASK-78          | m-7       |
| Settings: agent runtimes                                     | TASK-54, TASK-55 | m-3       |

### 14.5 Assistant and Ask

| Screen or part                                                                                                               | Cards                                                      | Milestone |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------- |
| The architecture the panel stands on (no screen)                                                                             | TASK-89                                                    | m-3       |
| Panel container: button, docked and overlay, context bar, "Now looking at" card, narrow sheet and minimised bar, Open in Ask | TASK-99                                                    | m-3       |
| Capability ids in "Tools here" and tool rows; tool set on an agent key                                                       | TASK-90                                                    | m-3       |
| Steps line and tool rows; cited tool results; live sources in the sources line                                               | TASK-91                                                    | m-3       |
| Blocks: table, entity, log, steps                                                                                            | TASK-92                                                    | m-3       |
| Confirmation; plan block and its guard; "via assistant"                                                                      | TASK-93                                                    | m-3       |
| Profiles, "Tools here" content, suggestion chips, context chips, UI intents and their undo                                   | TASK-94                                                    | m-3       |
| Blocks: chart, diff, diagram, stat                                                                                           | TASK-95                                                    | m-3       |
| Pass-through tools in "Tools here"; Settings: MCP servers                                                                    | TASK-102; TASK-73                                          | m-6       |
| Ask screen (built); gains blocks, tool rows, confirmations                                                                   | TASK-92, TASK-91, TASK-93                                  | m-3       |
| Sources line: a second engine; Settings: sources (built; retired by §7.4)                                                    | TASK-49                                                    | m-2       |
| Sources line: engine names link to the engine page; engines not searched are named with the reason                           | CE-1                                                       | m-2       |
| Profiles `estate.engines`, `estate.engine`, `estate.engine.add`                                                              | CE-1, then each engine card adds its tools and suggestions | m-2       |
| Citations into commits, pull requests, tasks and ADRs                                                                        | TASK-50                                                    | m-2       |
| Sentence provenance mark: documented, observed, inferred                                                                     | TASK-51                                                    | m-2       |
| Settings: answer quality (eval results); tool-choice evals per profile                                                       | TASK-52                                                    | m-2       |
| "Capture" on a conversation: lesson, decision or runbook change; "open a research task" on abstain                           | TASK-53                                                    | m-2       |
| Settings: models; the "model unavailable" and no-tool-calling panel states                                                   | TASK-76                                                    | m-6       |

### 14.6 Admin, platform and later

| Screen or part                                                                                                                                                                    | Cards   | Milestone |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------- |
| Audit: export as spans                                                                                                                                                            | TASK-86 | m-6       |
| Policy page; who may approve, shown on the plan page                                                                                                                              | TASK-71 | m-6       |
| Secrets page: inventory                                                                                                                                                           | TASK-44 | m-0       |
| Secrets page: broker state                                                                                                                                                        | TASK-72 | m-6       |
| Agent keys (built): tool set per key                                                                                                                                              | TASK-90 | m-3       |
| Settings: panel mode                                                                                                                                                              | TASK-99 | m-3       |
| Settings: realm manifest, read-only                                                                                                                                               | TASK-74 | m-6       |
| Settings: adapters, with out-of-process ones marked                                                                                                                               | TASK-75 | m-6       |
| Settings: sources of truth to sync with                                                                                                                                           | TASK-79 | m-1       |
| Household status page                                                                                                                                                             | TASK-84 | m-5       |
| No screen yet: a holding card. Each idea names its home when it is carded (voice and mobile actions would use the narrow shell; teaching mode the panel; a dry run the plan page) | TASK-87 | m-7       |

## 15. Suggested build order for the UI foundations

A suggestion (Spec). The board's stated dependencies are kept; nothing here reorders feature
slices, whose order is the operator's.

1. **TASK-101, shared Signal additions.** No dependency. It can run beside step 2. It unblocks
   every card that adds a state on the danger hue and every card that shows a diff.
2. **TASK-97, the shell and route map.** No dependency: it reframes what is built (inventory,
   the VM page, backups, plans, Ask, audit, keys) and lands the redirects. Everything below
   sits in it.
3. **TASK-98, the Inbox**, on TASK-97. It ships with the kinds that exist today (pending plans,
   backup flags) and is the landing page from then on.
4. **TASK-100, the command bar**, on TASK-97. Its Ask group hands to the Ask screen until the
   panel exists.
5. **TASK-99, the panel container**, on TASK-97. It can ship on today's cited Q&A, before the
   tool loop: the same conversation, docked, with the base context.
6. **TASK-89, then TASK-90, TASK-91, TASK-92, then TASK-93, TASK-94 and TASK-95**, as the board
   orders them. TASK-94 also depends on TASK-99 (added by this spec), since a profile needs the
   panel that reads it.
7. **TASK-45, then TASK-66, then TASK-46**, as the board orders them. TASK-46 also depends on
   TASK-97 (added by this spec). The matrix can ship with the built backup columns and gain a
   column as each source lands.
8. **TASK-69** (Timeline) has no stated dependency and can follow the shell at any point; the
   Changes tab then appears on every entity page.
9. **TASK-102** last of the assistant cards, after TASK-73 and TASK-90.

Each feature slice after that adds, in its own pull request: its state family, its inbox item
kind, its tab or report, its events on the Timeline, its capabilities and, where the view is
new, its assist profile.

## 16. Design-system needs, in short

The full proposal, with each addition checked against Signal's rules, is
[`additions-proposal.md`](../design-system/additions-proposal.md). In short:

- Seven new state families: Expiry, Drift, Check, Incident, Run, Update, Coverage. The built
  Verification, Restore proof and Backup flag families are used as they are.
- One rule change: `expired` and `down` join the states allowed on the danger hue.
- One new rule: states on the solid rung that one view shows together do not share an icon.
- Components and patterns: entity header, entity tabs, estate tree, coverage cell, command bar,
  inbox item, evidence view, timeline row, blast radius list, Diff view, tool row, confirmation,
  suggestion chip, context bar, "Now looking at" card, display blocks, assistant panel.
- Three chart tokens, each an alias of an existing value.

Context engines (§7.4) add proposals of their own. They are drawn in the round's files only
(`context-engines/round-1/src/kit.mjs`, `engines.css`) and are not yet in the additions
proposal; CE-1 adds them there, checked against Signal's rules, before it uses them. (Spec.)

- Three state families, on existing hues and rungs: **Engine** (reachable, slow, unreachable,
  not searched yet), **Sync** (synced, behind, failed), **Capability** (reported, in part, not
  reported, unknown). Engine stays apart from Check because "unreachable" must rank as an inbox
  item and "not searched yet" has no Check twin.
- One more rule change of the same kind as above: `unreachable` and Sync's `failed` join the
  states allowed on the danger hue. Both are failures.
- Icons: `engine`, `external`, `repo`.
- **Origin tag**: a small bordered tag for where a value comes from (file, environment, in app,
  default). Every screen that follows ADR-0043 can use it.
- **Secret reference chip**: a dashed mono chip with a key icon. A name, never a value.
- **Tag**: a neutral bordered label for a plain attribute (adapter, parser, "personal"). Pills
  are for state and chips for citations and filters; nothing existed for an attribute.
- **Stat row**: six figures in one bordered row, for Retrieval.
- **Stacking table**: a table whose rows become labelled stacks under 700 px, as the built
  Backups page does by hand.
- **Empty state for "not reported"**: a dashed sunken box that says what is missing, why, and
  what to use instead.

## 17. Open questions

Each is stated once here. Elsewhere the spec points to it.

| #   | Question                                                                                                                                                                                                                                                                                                          | Who decides                                                | Until then                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Q1  | Which effect class starting an agent run belongs to: a record write, a change, or its own class                                                                                                                                                                                                                   | The operator, in TASK-89, after seeing it live             | Answered 2026-12-13: a record with its own mark, "starts a run" (ADR-0116)                                              |
| Q2  | Whether the four architecture decisions of the capabilities proposal are accepted as ADRs                                                                                                                                                                                                                         | The operator, in TASK-89                                   | §11 is a proposal wherever it is tagged TASK-89                                                                         |
| Q3  | Whether an inbox item escalates to a more urgent group as a deadline nears, and at what limits                                                                                                                                                                                                                    | The operator, in TASK-98's spec                            | An item's group is fixed by its kind                                                                                    |
| Q4  | Whether the built `proof stale`, `unproven` and `overdue` flags should sit on a rung that matches their inbox rank (see the additions proposal, "Rungs and inbox rank")                                                                                                                                           | The operator, in TASK-98's spec                            | The built rungs stand; rank is carried by the group heading                                                             |
| Q5  | Whether to change the icons of four built Backup flag states to end shared icons                                                                                                                                                                                                                                  | The operator, in TASK-101's spec                           | The built icons stand                                                                                                   |
| Q6  | Where per-service metadata lives (documented, purpose, expected backups): the IaC repo, deployment config or a context engine                                                                                                                                                                                     | The operator, in TASK-46's spec                            | The Documented column is absent                                                                                         |
| Q7  | Route names, and whether `/vms/:vmid` and `/backups` redirect or stay as aliases                                                                                                                                                                                                                                  | TASK-97's spec                                             | §5.7 as proposed                                                                                                        |
| Q8  | What a household viewer signs in with, and what the status page may reveal                                                                                                                                                                                                                                        | The operator, in TASK-84 and TASK-71                       | Not designed beyond its place in §12                                                                                    |
| Q9  | Whether the "Ask about this" control should be removed from pages where it adds no selection                                                                                                                                                                                                                      | The operator, in review of this spec                       | Removed, as §11.1 proposes                                                                                              |
| Q10 | Whether more than one plan in a turn should fold to plan rows, and a destructive plan render compact                                                                                                                                                                                                              | The operator, in TASK-93's spec                            | As §11.11 proposes                                                                                                      |
| Q11 | Whether the capabilities proposal takes the confirmed design's context rule: the context bar is the one place the view is named, the prompt field holds a chip only for a selection, and "Leave this view out" is in the expanded bar. The proposal says "the prompt field shows the context as a removable chip" | The operator, in TASK-89, which mirrors it or overrules it | As §11.5 describes, following the confirmed mock-up                                                                     |
| Q12 | Whether infra-plane's built-in sources (the repository's own documents, and the live sources such as backups and health) get a row in the Context engines list, or only external engines do                                                                                                                       | The operator, in CE-1's spec                               | Only Akashic instances and `source-mcp` engines are listed. Live sources stay in the Inbox's "Sources reporting" (§6.6) |
| Q13 | How Documented by tells which service a document is about: declared metadata (Q6), a search for the service's name per engine, or links the engine reports. TASK-114 found that a plain search misses notes about a named entity                                                                                  | The operator, in CE-9's spec, with Q6                      | Documented by is not built; the Documented column is as TASK-46 built it                                                |
| Q14 | When an engine counts as unreachable and as slow (how many failed searches in a row, or for how long), and which inbox group its item belongs to                                                                                                                                                                  | The operator, in CE-4's spec                               | The item ranks "This week"; the limits are CE-4's proposal                                                              |
| Q15 | Whether a change to an engine's configuration is a plan at the gate, as the operator's rule for the round says, or an audited record operation with a preview and an inverse, as ADR-0043 made host access. Adding an engine and a resync reach an external system; raising a deadline does not                   | The operator, in CE-6's spec                               | Every engine write is a plan (§7.4)                                                                                     |
| Q16 | Whether an operator's Try a search is written to the audit log, and who may run it against an engine labelled personal once there is more than one person                                                                                                                                                         | The operator, in CE-2's spec and TASK-71                   | It is recorded as other reads are, and not as an answer; any signed-in operator may run it                              |
| Q17 | Whether captured items (TASK-53) reach an engine through a new optional `write` on the port or stay as TASK-53 built them, and so whether "Captured for this engine" is driven by a capability                                                                                                                    | The operator, in the ADR that supersedes ADR-0015 (CE-5)   | The section is not built. Capture works as TASK-53 built it                                                             |

## 18. What the mock-ups showed to be weak

From the round-2 findings. Each is answered, accepted or deferred.

| Finding                                                                                                      | This spec                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Tools here" scrolled away and updated out of sight                                                          | **Answered** by the operator's required change: the pinned context bar and the "Now looking at" card (§11.3, §11.4)                                                           |
| Docked costs the Estate pages their tree under 1600 px                                                       | **Accepted** (Orchestrator, call 3). The Tree button and the command bar are the ways through (§5.6)                                                                          |
| The header crowds between the drawn widths                                                                   | **Answered** (Orchestrator, call 2): below 1280 px the Inbox link stays and the other four links collapse into one menu button (§5.6)                                         |
| In-chat approval strains with more than one plan; the destructive block is the tallest and holds no decision | **Answered as a proposal**: further plans fold to rows; a destructive block is compact (§11.11, Q10)                                                                          |
| "Open the raw change, then approve" can be clicked through                                                   | **Accepted**, on the operator's decision 6. The gate enforces; the guard is friction (§8.2)                                                                                   |
| The confirmation and the plan block look alike                                                               | **Answered** (Orchestrator, call 1): the confirmation is an inline block with no border, no fill and no band (§11.8)                                                          |
| A ui intent and a read arrive in one turn; the mark rule is missing                                          | **Answered as a proposal**: the mark is the turn's strongest effect (§11.7). TASK-89 adopts or replaces it                                                                    |
| The built backup states do not rank the way the inbox does                                                   | **Deferred** to Q4. Rank is carried by the group heading, not the rung (§6.3)                                                                                                 |
| The built flags share icons with other states                                                                | **Deferred** to Q5, with a resolution proposed in the additions proposal                                                                                                      |
| There is no restore-test plan to draw                                                                        | **Answered**: the action is "Record a restore proof" and opens the form; scheduling a drill arrives with TASK-40 (§6.2)                                                       |
| The Backups page lists subjects, the matrix lists services                                                   | **Answered as a proposal**: from the column heading the report is filtered to services (§7.3)                                                                                 |
| Overlay covers the subject and closes on navigation                                                          | **Accepted** as the variant's trade-off. Docked is the default (Operator, decision 9)                                                                                         |
| Docked and overlay differ only from about 1000 px up                                                         | **Accepted**; stated in §5.6 and §11.2. Under 1000 px the mode toggle is hidden                                                                                               |
| At 390 the minimised bar is one more bar                                                                     | **Accepted**, and limited: the bar shows only while a conversation has turns (§11.12)                                                                                         |
| Grouping keeps rank, and bends it                                                                            | **Accepted**: each member keeps its own rank as a tag, and grouping is undoable view state (§6.3)                                                                             |
| Landing on the matrix is weak at 390                                                                         | **Closed** by the operator's decision 8: the landing page is the Inbox. The gaps list stays unranked on purpose (§7.1)                                                        |
| The removed diff line leans on the strike-through                                                            | **Accepted**: the fill differs by 1.19:1 (light) and 1.25:1 (dark); the strike-through and the gutter mark carry it, with no red or amber (additions proposal, Diff view)     |
| Two ways in on every page                                                                                    | **Answered as a proposal**: "Ask about this" only where it adds a selection (§11.1, Q9)                                                                                       |
| The panel is not offered on Ask                                                                              | **Accepted**: Ask is the conversation at full width (§11.1)                                                                                                                   |
| Only one report is drawn; two column-to-report mappings were guesses                                         | **Answered as a proposal**: Documented and Log-capped open Hygiene, Image-pinned opens Updates (§7.1, §7.3). The other five reports are not drawn; each card draws its own    |
| "Tools here" is a flat list of about fifteen                                                                 | **Partly answered**: view tools first, base set after, behind the context bar, in a list that scrolls inside itself (§11.3). No further grouping is designed                  |
| The Inbox profile shows 17 tools; the proposal lets a turn see about 15                                      | **Deferred** to TASK-89 and TASK-94. The bar counts the profile's tools, and the list's last line gives the limit. Which tools drop out of a turn is not drawn (§11.3, §11.6) |
| One card for a run of page changes loses the pages passed through                                            | **Accepted**: the card names the page the operator is on. A change of view between two turns stays as a one-line marker (§11.4)                                               |
| The suggestion row shows one or two chips whole at 420 px                                                    | **Accepted**: the row scrolls sideways and holds the same prompts as the card, so nothing is lost (§11.4)                                                                     |
| "Leave this view out" is two steps away                                                                      | **Accepted**: it is a rare action, and the view is named once, in the bar (§11.5, Q11)                                                                                        |
| The menu button hides the counts on Plans and Agents                                                         | **Accepted**: both are also inbox items, so the Inbox count, which stays in view, covers them (§5.3, §5.6)                                                                    |
| An inline confirmation is easier to scroll past in a long answer                                             | **Accepted**: the bold question, the "asks first" mark and the primary Confirm button carry it (§11.8)                                                                        |
| Several record writes in one turn are not drawn                                                              | **Deferred** to TASK-93's spec. Decision 1 stands: one confirmation, listing every record (§11.8)                                                                             |

Not drawn in any round, and so designed here in words only: the node, VM, stack and share pages
in the new frame; every report but Backups; the incident page; the Agents list; Policy, Secrets
and Settings; the household status page; the command bar's result groups beyond what round 1
showed. The card that builds each one draws it first if its layout is in doubt.
