# Product, design round 1: brief

Task: TASK-96 (design the long-term product: information architecture, key screens and
design-system additions). Opened 2026-12-11 on the operator's word: "kick off a design rounds
which takes the existing tasks and placeholder tasks in backlog ... and proposes a long-term full
design spec including mockups and tweaks to the design system if necessary, then update the
backlog tasks as necessary."

## The question

The roadmap (TASK-37 to TASK-87, eight milestones) adds about twenty new kinds of thing to a
product that today has six top-level pages: Inventory, Ask, Conversations, Plans, Audit, Agent
keys. Backups, restore proofs, expiries, host hygiene, storage, containers, services, dependencies,
drift, deploys, image updates, health checks, logs, alerts, incidents, a change timeline, agent
runs, schedules, runbooks, policy, secrets names. A top bar of links does not hold that.

One thing is open in this round: **the spine of the product.** Where the operator lands, how they
find a thing, and how cross-cutting work (every backup, every expiry) and per-thing work (this
service) reach each other. Everything else is decided or follows from the pick:

- The visual language is Signal ([decision](../../../decisions/task-9-design-direction.md),
  [system](../../design-system/README.md)). Its reserved hues and rungs hold.
- The Ask screen is the History rail ([decision](../../../decisions/task-36-chat-layout.md)). No
  option changes the Ask screen itself; options differ only in how the operator reaches it and
  what it is scoped to.
- Every write is a plan behind the gate (ADR-0009). Every approval shows the raw change
  (TASK-86, I7). Agents are principals with keys (ADR-0008).

The proposed design-system additions (below) are the same on all three pages, so that the
options differ in structure only. They are evaluated in the spec, not picked in this round.

## The options

### A. Console

A persistent left sidebar of sections grouped by domain. Home is an **Overview**: one summary
panel per domain (estate, reliability, changes, incidents, agents), each with counts and the top
two or three items, each linking to its section.

Sidebar groups (wide), with the cards each section serves:

- **Overview**
- **Estate**: Hosts and VMs (TASK-7, 65), Stacks and containers (45), Services (46), Storage (43),
  Map (47, 80)
- **Reliability**: Backups (39, 40), Health (66), Expiry (41), Hygiene (42)
- **Changes**: Plans, Deploys (59), Drift (48, 60), Updates (61), Timeline (69)
- **Incidents**: Alerts (68), Incidents (70)
- **Knowledge**: Ask, Conversations, Documents (49, 50, 53)
- **Agents**: Runs (54, 56), Schedules (38), Runbooks (77), Keys
- **Admin** (bottom of the sidebar): Audit, Policy (71), Secrets (44, 72), Settings

The sidebar collapses to icons at medium width and behind a menu button on narrow screens.
Ask is a section like any other.

Thesis: everything has an address; the operator always knows where they are.
Risk: about twenty-five destinations, and the operator has to go and look; the Overview tends to
become a wall of tiles.

### B. Inbox

Home is the **Attention inbox**: one ranked list of every item that needs the operator, whatever
its source. An item is a plan awaiting approval, a failed or missing backup, an overdue restore
proof, a certificate about to expire, drift found, an image update, an alert or incident, an agent
run waiting for input. Each item says what is wrong, since when, and the next action (approve,
open a plan, snooze with a reason, dismiss with a reason). Selecting an item opens its
**evidence view** in place (master-detail on wide screens, a pushed page on narrow): the facts,
their sources and ages, and the action. "Ask about this" opens Ask scoped to the item.

Top-level navigation is five items: **Inbox** (with a count), **Estate** (one searchable list of
hosts, VMs, stacks and services, each with an entity page), **Timeline**, **Ask**, **Agents**.
Audit, policy, secrets, keys and settings sit under the user menu as **Admin**. Cross-cutting
reports (all backups, all expiries) are filtered views of Estate, reached from an inbox item's
evidence or from Estate's filter chips.

Thesis: the product's job is to say what needs you, with the proof; healthy things stay quiet.
Risk: what is fine is invisible, so trust rests on the ranking and on "all clear" being believed;
reports are one step further away than in A.

### C. Estate

Entity-first. Home is the **coverage matrix**: every service as a row, against the columns
monitored, backed up, restore-tested, documented, image-pinned, log-capped, in sync (TASK-46,
B7). A left **estate tree** (host, then VM, then stack, then service) is always present on wide
screens. Every feature is a **tab on the entity page**: Overview, Backups, Health, Changes,
Dependencies, Logs, Docs, Secrets. Which tabs appear depends on the kind of entity.

A **command bar** (Ctrl or Cmd+K, and a visible search field in the header) does three jobs:
go to any entity, run an action (which becomes a plan), and ask a question. Opened on an entity
page, its scope chip names that entity, and Ask answers about it. Cross-cutting pages (Plans,
Timeline, Audit, Agents) sit in a slim top bar.

Thesis: the realm is the interface; every fact lives on the thing it is about.
Risk: cross-cutting work (every backup, every expiry) is harder; the tree grows long; entity pages
accrete tabs.

## What every option must show, with the same fixture

Seven screens, in each option's own structure, switchable on the page:

1. **Home**: the option's landing page (A Overview, B Inbox, C coverage matrix).
2. **Service page** for `photos`: state, its host and VM and stack, backup row, health checks,
   dependencies, secret names (names only, never values), linked documents, recent changes, and
   an "Explain this" panel that is a cited answer (citation chips as in the Ask screen).
3. **Backups across the estate** (TASK-39, the next slice): per service, last run, verify status,
   a size-trend sparkline, restore-proof age, and the gap row for `wiki` (volume with no backup).
4. **Approve a change**: the deploy plan for `media-server` (image bump). Plan card anatomy as
   built (`PlanCard`), plus: blast radius (two dependents), the raw diff of the compose change,
   the exact command, and the snapshot-before-risky-action guard (TASK-64). Non-destructive.
5. **Timeline**: the last 24 hours, newest first: commits, merges, a deploy, a hypervisor task,
   container restarts, an alert, backup runs. The disk alert and its restarts are grouped as an
   incident (TASK-69, 70).
6. **Agent run**: the investigator on "photos is slow" (TASK-56): its hypotheses, every tool call
   with arguments and a result summary, the runbook it loaded, and the run paused in
   **input-required** on a proposed plan (raise the VM's memory), with an approve link to the plan.
7. **Ask in context**: how the option reaches Ask. A: the Ask section, as built. B: "Ask about
   this" from the disk-alert evidence, opening the Ask screen with a scope chip. C: the command
   bar opened on the `photos` page with the scope chip `photos`, the answer shown in the bar's
   panel with a link to continue in the Ask screen. The answer and its chips are the same text
   in all three.

Also on every page: light and dark theme, a narrow (390 px) and a wide (1440 px) view, visible
keyboard focus, and skip-to-content.

## Fixture (placeholders only; no site data)

- Realm `example.internal`. One hypervisor node `pve-example-01`, online.
- VMs `vm-example-01` to `vm-example-04` (01 to 03 running, 04 stopped).
- Stacks and services: `photos` (vm-example-02), `media-server` (vm-example-02), `wiki`
  (vm-example-03), `reverse-proxy` (vm-example-01), `dns` (vm-example-01), `monitoring`
  (vm-example-03), `home-automation` (vm-example-04, stopped).
- `photos` depends on the share `share-example-01` and on `reverse-proxy`. `media-server`
  depends on the same share; `reverse-proxy` and `photos` depend on `media-server` (the two
  dependents in the blast radius).
- Backups: `photos` verified 1 day ago, restore proof **94 days** old (overdue past 90);
  `media-server` verified, proof 12 days; `wiki` database volume **has no backup** (gap);
  `monitoring` last run **failed** 6 hours ago; `dns` and `reverse-proxy` verified, proof fresh.
- Certificate for `wiki.example.internal` expires in **6 days**.
- Drift: `reverse-proxy` compose file on host differs from the repo (one changed line).
- Image update available for `media-server` (1.42.1 to 1.43.0), with a three-line changelog
  summary; its deploy plan is **pending** approval.
- Alert: disk 87 percent on `vm-example-03`, firing 40 minutes; grouped with two `wiki`
  container restarts into incident "Disk pressure on vm-example-03".
- Agent run: investigator, key `agent-investigator`, run started 12 minutes ago, 7 tool calls,
  input-required.
- Operator `demo-operator`. Times relative to a fixed "now".

Inbox ranking (B; also the order of A's Overview items and C's matrix flags): pending plan,
incident, failed backup, missing backup, expiring certificate, overdue restore proof, agent
waiting, drift, image update.

## Proposed design-system additions (same on all three pages)

These are proposals for the spec, drawn in the mock-ups so the operator can see them. All obey
Signal's rules: amber (`warn`) only for destructive; red (`danger`) only for failure, refusal,
invalid or unsupported; every state is icon plus label; needs-action and in-flight use the
`action` hue on the solid rung.

New state families (icon, hue, rung):

| Family    | States                                                                                                                                                                                                                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backup    | verified (CircleCheck filled, ok, mid); running (HalfCircle, action, solid); failed (CircleX filled, danger, solid); missing (CircleDashed, action, solid); unverified (CircleHelp, unknown, pale, dashed)                         |
| Proof age | fresh (ShieldCheck, ok, mid); due (Clock, stale, pale); overdue (ShieldAlert, action, solid); none (CircleDashed, unknown, pale, dashed)                                                                                           |
| Expiry    | valid (Circle filled, ok, mid); expiring (Hourglass, action, solid); expired (CircleX filled, danger, solid)                                                                                                                       |
| Drift     | in sync (Equal, ok, mid); drifted (GitCompare, action, solid); unchecked (CircleDashed, neutral, pale)                                                                                                                             |
| Check     | up (Circle filled, ok, mid); down (CircleX filled, danger, solid); flapping (Activity, action, solid); silent (BellOff, stale, pale)                                                                                               |
| Incident  | open (Siren, action, solid); acknowledged (HalfCircle, info, mid); resolved (CircleCheck ring, neutral, pale)                                                                                                                      |
| Run       | submitted (CircleDashed, neutral, pale); working (HalfCircle, action, solid); input required (Hand, action, solid); completed (CircleCheck filled, ok, mid); failed (CircleX filled, danger, solid); canceled (Ban, neutral, pale) |
| Update    | available (ArrowUpCircle, info, mid); pinned (Pin, neutral, pale); current (CircleCheck ring, ok, mid)                                                                                                                             |

Rule changes these need (to be confirmed in the spec): the `danger` allowlist grows to include
`expired` (Expiry) and `down` (Check). The "no rung holds more than three states" rule holds for
every family above (Run has two on action solid, one on danger solid).

New components (anatomy only; tokens are existing ones):

- **Diff view**: unified diff, mono. Added lines on `--pill-ok-bg` with a `+` gutter; removed lines
  on `--bg-sunken` with a `−` gutter and `--fg-muted` text. Not red: removal is not failure. A
  destructive plan keeps its amber band from `PlanCard`; the diff does not add colour.
- **Sparkline**: one series in `--ic-accent`, a forecast segment dashed, a threshold line in
  `--ic-neutral`; the last value is printed as text beside it. No new hues.
- **Age meter**: a fact's age against its limit ("94 d / 90 d") with the Proof age pill.
- **Entity header**: kind icon, name (mono), breadcrumb host / VM / stack, the entity's top pills,
  and its actions.
- **Coverage cell**: one Signal pill, compact (icon only, label in the accessible name and a
  tooltip).
- **Timeline row**: time (mono, tabular), actor tag, kind icon, one-line summary, link; a group
  row for an incident.
- **Tool-call row**: tool name and arguments (mono), duration, result summary, expandable raw
  result; read-only tools marked by an icon, write proposals become a plan link.
- **Blast radius list**: the affected entities, each with its relation ("reads share",
  "routes to").
- Option-specific: A **sidebar nav**; B **inbox item** and the **evidence view**; C **estate tree**,
  **entity tabs** and the **command bar**.

## The form of the round

Following the chat round (docs/design/chat/round-1): three static pages and an overview, generated
by a dependency-free `build.mjs` from `src/`, using the real Signal tokens copied verbatim from
`packages/ui/src/styles/tokens.css`. Each page is **self-contained** (one HTML file, styles and
script inline, no network request) and opens from disk. The pages are mock-ups, not the product:
no React, no server.

## How the operator compares

The overview page states each option's thesis and main risk, and links the three pages. The
orchestrator attaches screenshots of the home and service page, wide and narrow.

## What the round ends with

The operator picks one option, asks for a hybrid, or asks for a second round. The pick is
recorded in `docs/decisions/task-96-product-ia.md`. The product design spec
(`docs/design/product/SPEC.md`) is written against the pick, and the roadmap cards are updated
from the spec.
