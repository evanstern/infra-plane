# Feature Specification: App shell and route map

**Feature Branch**: `claude/project-thread-moenit` (task TASK-97)

**Created**: 2026-12-11

**Status**: Draft

**Input**: TASK-97, scoped by `docs/design/product/SPEC.md` §5 (header, top bar, user menu,
estate tree, responsive rules, route map) and §7.2 (entity pages), and
`docs/design/design-system/additions-proposal.md` §4.1 (entity header, entity tabs, estate tree).
Confirmed drawing: `docs/design/product/confirmed/hybrid.html`.

## Context

Today the web app has one header with seven flat links (Inventory, Backups, Ask, Conversations,
Plans, Audit, Agent keys). The product design puts every page in one shell: a header with five
section links, a user menu, an estate tree beside the Estate and entity pages, and entity pages
with tabs in the address. This feature builds that shell around what is already built. It adds no
data source: the tree and pages show what the built ports return.

## Decisions this spec makes

The product spec leaves these to TASK-97 (tag "Spec" there, and Q7).

- **D1. Links appear when their page exists.** SPEC §5.4 says a user-menu link whose page is not
  built is left out, not disabled. This spec applies the same rule to the top bar. The five links
  keep their fixed order (Inbox, Estate, Plans, Timeline, Agents); each is shown once its route
  exists. When this feature merges, Estate and Plans show; Timeline shows if TASK-69 has merged
  (it is built in parallel, lane C); Inbox arrives with TASK-98 and Agents with TASK-54. The
  links are declared in one list with an "available" flag, so a later card turns its link on with
  a one-line change.
- **D2. The landing page.** `/` redirects to `/inbox` once the Inbox exists; until then to
  `/estate`. The redirect target is the first available link of the list, so TASK-98 changes
  nothing here.
- **D3. Route names (Q7).** SPEC §5.7 is adopted as written. Old addresses **redirect**
  (HTTP 301 from the loader), they are not kept as aliases: `/vms/:vmid` → `/estate/vms/:vmid`;
  `/backups` → `/estate/reports/backups`; `/backups/vm:<id>` → `/estate/vms/<id>/backups`;
  `/backups/service:<name>` → `/estate/reports/backups/service:<name>` (the built subject page,
  until TASK-46 gives services their own pages). Query strings are carried over.
- **D4. Tabs register in one place.** Each entity kind has an ordered tab list in one module.
  A tab is a nested route under the entity's address (`/estate/vms/:vmid/<tab>`; the Overview is
  the index). A card adds a tab with one list entry and one route module; it never edits the
  shell, the header or the frame. The fixed order of SPEC §7.2 is the list's order.
- **D5. Tabs built now.** VM: Overview (today's VM page: state, actions), Backups (the built
  subject page for `vm:<id>`), Snapshots (today's snapshot section, moved to its own tab). Node:
  Overview (node state and its VMs, today's Inventory rows for that node). A tab whose loader
  finds nothing to show is hidden (SPEC §7.2 "a tab appears only when the entity has something to
  show"): the Backups tab shows only when the VM is a backup subject.
- **D6. The Estate page.** Until TASK-46's matrix, `/estate` is today's Inventory list (nodes and
  VMs), titled "Estate", with node names linking to `/estate/nodes/:node` and VMs to their page.
- **D7. The tree's top flag.** A row's flag is the most urgent state among its own and its
  children's, from what is built: node `offline`/`unknown`, VM `unknown`, and each VM's backup
  flags (worst first, in the server's severity order). Urgency order: solid rung before mid before
  pale; within a rung, danger before action before the rest. With none, no pill.
- **D8. Settings.** `/settings` is built now as a small page that holds the theme choice (moved
  from nowhere; the header toggle stays). Later cards add their sections. Policy and Secrets are
  left out of the user menu until TASK-71 and TASK-44.
- **D9. Breakpoints.** SPEC §5.6 is adopted: all five links from 1280 px; 1000 to 1279 the Inbox
  link stays and the rest collapse into one menu button (labelled with the current section, or
  "More" on the Inbox; with only Estate, Plans and Timeline built, the button still collapses
  whatever links exist besides Inbox); the tree shows from 1000 px and is a drawer below; under
  700 px a bottom tab bar holds the links and entity tabs become a "Section: <tab>" menu button.
  The panel-docked rules of §5.6 wait for TASK-99.
- **D10. Header slots.** The header leaves named slots for the command bar (TASK-100) and the
  Assistant button (TASK-99), rendered empty now, so those cards fill a slot without moving
  anything.
- **D11. Counts.** Plans shows its count of pending plans as text (TASK-101's count-as-text):
  "Plans 2", accessible name "Plans, 2 plans pending". Inbox and Agents counts come with their
  cards. A count that fails to load is left out, never shown as 0.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - One header on every page (Priority: P1)

The operator sees the same header everywhere: wordmark, section links in a fixed order with the
current one marked, the theme toggle and a user menu holding Audit, Agent keys, Settings and
Sign out. A "Skip to content" link comes first.

**Independent Test**: load each built page and check the header, the marked section and the menu.

**Acceptance Scenarios**:

1. **Given** any signed-in page, **Then** the top bar shows the available links in the order
   Inbox, Estate, Plans, Timeline, Agents, and the current section has `aria-current="page"`;
   entity pages and reports mark Estate.
2. **Given** the user menu opened from the operator's name, **Then** it holds Audit, Agent keys,
   Settings and Sign out, and no link to an unbuilt page.
3. **Given** pending plans, **Then** "Plans 2" shows as text and its accessible name says
   "Plans, 2 plans pending".
4. **Given** keyboard focus at the top of a page, **Then** the first Tab reaches "Skip to
   content", which moves focus to the main region.

### User Story 2 - Every address still works (Priority: P1)

Bookmarks keep working.

**Acceptance Scenarios**:

1. **Given** `/`, `/vms/:vmid`, `/backups`, `/backups/:key` (both kinds), **Then** each redirects
   per D2 and D3 and lands on a working page.
2. **Given** `/plans`, `/plans/:id`, `/ask`, `/ask/:id`, `/conversations`, `/audit`,
   `/agent-keys`, `/design`, **Then** each still resolves at the same address.
3. **Given** the e2e suite updated for the new addresses, **Then** it passes.

### User Story 3 - Entity pages with tabs (Priority: P1)

The operator opens a VM and moves between Overview, Snapshots and Backups; each tab is its own
address, and Back returns to the tab before.

**Acceptance Scenarios**:

1. **Given** `/estate/vms/:vmid`, **Then** the entity header shows the breadcrumb (realm / node /
   VM), the kind icon, the name in mono, the state pills and the actions; below it the tab list.
2. **Given** a tab chosen, **Then** the address becomes `/estate/vms/:vmid/<tab>` and Back returns.
3. **Given** a VM that is not a backup subject, **Then** no Backups tab shows.
4. **Given** the tab list, **Then** arrow keys, Home and End move focus (roving focus).
5. **Given** a width under 700 px, **Then** the tabs are a menu button "Section: <tab>".
6. **Given** a node page `/estate/nodes/:node`, **Then** it shows the node's state and its VMs.

### User Story 4 - The estate tree (Priority: P2)

Beside the Estate and entity pages a tree lists realm, nodes and VMs with each row's top flag.

**Acceptance Scenarios**:

1. **Given** the Estate page or an entity page at 1000 px or wider, **Then** the tree shows on
   the left with the current entity marked `aria-current`; on Plans, Timeline, Audit and the
   other pages it does not show.
2. **Given** a width under 1000 px, **Then** a Tree button before the breadcrumb opens the tree
   as a drawer, which closes on a choice and on Escape.
3. **Given** the tree focused, **Then** arrow keys move and expand, Enter opens.
4. **Given** a VM with a `no backup` flag, **Then** its row and its node's row show that pill
   (D7).

### User Story 5 - Responsive header (Priority: P2)

**Acceptance Scenarios**:

1. **Given** widths 1600, 1440, 1280, 820 and 390 px, **Then** no header control overlaps
   another (checked by bounding boxes in e2e).
2. **Given** a width from 1000 to 1279 px, **Then** the links other than Inbox sit in one menu
   button; under 700 px they move to a bottom tab bar.

### Edge Cases

- An unknown VM id: the entity frame shows "No VM with id N" in the page body, as today, with
  Estate marked.
- The hypervisor is unreachable: the tree and pages show the last confirmed data with the built
  stale marker; the tree never empties silently.
- A malformed `/backups/:key`: redirects nowhere; shows today's not-found text under
  `/estate/reports/backups/:key`.
- A signed-out visitor on any new address gets the sign-in card (TASK-29 behaviour), not an error.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: One shell MUST wrap every signed-in page, with the header of SPEC §5.1 (skip link,
  wordmark, command-bar slot, top bar, assistant slot, theme toggle, user menu).
- **FR-002**: The top bar MUST list Inbox, Estate, Plans, Timeline, Agents in that order,
  showing only those whose page exists (D1), marking the current section.
- **FR-003**: The user menu MUST hold Audit, Agent keys, Settings and Sign out, and leave out
  links to unbuilt pages.
- **FR-004**: Routes MUST follow SPEC §5.7 for what exists today, with the redirects of D2 and D3.
- **FR-005**: Entity tabs MUST be declared in one ordered list per entity kind and mounted as
  nested routes (D4); hidden when empty (D5).
- **FR-006**: The VM page MUST be split into Overview, Snapshots and Backups tabs with no loss of
  function (actions, snapshots, backup proof form).
- **FR-007**: The estate tree MUST show realm, nodes and VMs with top flags (D7), as a column from
  1000 px and a drawer below, only on Estate and entity pages.
- **FR-008**: The responsive rules of D9 MUST hold at 1600, 1440, 1280, 820 and 390 px.
- **FR-009**: Counts MUST be text with an accessible name (D11).
- **FR-010**: `/settings` MUST exist with the theme choice (D8).

### Key Entities

- **Section link**: id, label, address, available, optional count.
- **Entity tab**: entity kind, id, label, route, shown-when.
- **Tree node**: kind (realm, node, VM), name, address, top flag, children.

## Success Criteria _(mandatory)_

- **SC-001**: Every address that works on main today resolves (directly or by one redirect) in
  the e2e walk.
- **SC-002**: At the five checked widths no header control overlaps another.
- **SC-003**: A later card adds a tab or turns on a top-bar link by editing one list and adding
  one route module, with no change to the shell (shown by the Snapshots tab being added that way).
- **SC-004**: The full test suite passes with more tests than before; the token check passes.

## Assumptions

- The realm name shown at the tree's root comes from existing configuration if there is one;
  otherwise the root reads "Estate".
- Pending-plan count comes from the existing plans list API filtered to pending; no new endpoint.
- TASK-69 (lane C) builds `/timeline`. If it merges first, this feature turns its link on; if
  this feature merges first, TASK-69 turns it on (one-line change, D1) and registers its Changes
  tab (D4).
