# Feature Specification: Assist profiles and UI intents

**Feature Branch**: `claude/project-thread-k8jklu` (TASK-94, wave 1 product build sweep, lane B)

**Created**: 2026-12-11

**Status**: Draft

**Input**: Backlog TASK-94. "A view tailors the assistant by exporting a profile; the pop-out
reads the current route's profile. Profile schema (id, context, tools, intents, suggestions,
preamble); route export; context snapshot of ids re-read on the server; ui intents (select,
filter, highlight, navigate) as client-side tools; profile and context stored per turn."
Architecture: ADR-0025 (accepted 2026-12-11; operator answer 2: a profile prioritises reads and
restricts writes to the view; Q11 context rule confirmed). Product: SPEC.md §11.3 to §11.9;
design system: additions proposal §4.9. Built on TASK-99 (panel, context bar, "Now looking at"
and "Here I can" cards), TASK-90 to TASK-95 (registry, tool loop, displays, plans and records),
TASK-98 (Inbox and its record operations), TASK-69 (timeline).

## Context

The panel (TASK-99) exists and its context bar says "No tools here yet". The chat runs one tool
set, `chat.base`, for every question. The Inbox's record operations (`inbox_snooze`,
`inbox_dismiss`, `inbox_undo`) exist with `preview` and inverse but are in no tool set.

## Design decisions for this spec

1. **Profiles are data in the core**, keyed by id, so the server resolves them; each web route
   exports its profile id (route `handle.assist = "<id>"`), and the panel reads the deepest
   matched route's id. A route with none gets `base`.
2. **Profile shape** (ADR-0025): `id`, `name`, `context` (zod schema of ids, in contracts),
   `tools` (operation ids put first), `writes` (record operation ids and plan action kinds the
   view allows), `intents` (ui intents the page performs), `suggestions` (prompt, optional
   effect), `preamble` (two or three sentences), `limit?` (one sentence).
3. **Tool set per turn** = the profile's `tools`, then the base set, then the profile's `writes`,
   resolved by port features, trimmed to 15 in that order. Base set: `list_timeline` (history
   events), `get_vm` (get entity), `show`, `ui.navigate`; knowledge search and fetch stay the
   built retrieval. `plan_change` is offered only where `writes` names plan kinds, and the core
   refuses a `plan_change` whose action is not in the profile's kinds.
4. **Profiles shipped** (SPEC §11.6 table, for views that exist on main):

   | Profile                 | Puts first                                   | Writes                                     | Intents                   |
   | ----------------------- | -------------------------------------------- | ------------------------------------------ | ------------------------- |
   | `inbox`                 | inbox list, plan read                        | `inbox_snooze`, `inbox_dismiss`; backup run | select, filter, navigate  |
   | `inbox.item`            | the item's evidence reads, timeline          | `inbox_snooze`, `inbox_dismiss`; the kind's plan | select, navigate     |
   | `estate.vm`             | get_vm, snapshots, backups, task log         | VM power, snapshot, backup plan kinds      | navigate (tabs)           |
   | `estate.report.backups` | list_backups, get_backup_subject             | backup run                                 | filter, navigate          |
   | `plans.plan`            | get_plan, task log                           | none: the assistant only reads here        | navigate                  |
   | `timeline`              | list_timeline                                | none                                       | filter, select, navigate  |
   | `base`                  | the base set                                 | none                                       | navigate                  |

   Moving the Inbox record operations into `inbox` and `inbox.item` follows SPEC §11.6 and
   operator answer 2; they stay out of every agent tool set. Views not listed (node, coverage,
   agents, admin) get a profile from the card that builds or extends them.
5. **Context is ids.** The browser sends `{ profileId, context }`; the server validates it
   against the profile's schema (unknown keys rejected), then reads each id through ports and
   adds the facts as live chunks before the tool phase. "Leave this view out" sends `base`
   context with the view's tools kept (SPEC §11.5).
6. **UI intents are client-side tools.** `ui.select`, `ui.filter`, `ui.highlight`,
   `ui.navigate` (and group/sort where declared) are `ui` operations with strict inputs; the core
   never runs them: it validates the input against the view's declared intents, records the
   step, and emits a `ui-intent` data part. The browser applies it only if the current view
   still declares it, shows the view action line with Undo, and the page shows its own undo.
   Intents write nothing on the server (AC #4) and are not audited as writes (the step is in the
   turn). An intent never fills a form.
7. **Stored per turn.** Each answer stores `profileId` and `context`; the Ask screen shows where
   a question was asked.
8. **Panel UI.** The context bar shows the view's name and tool count and expands to "Tools here"
   (view tools first, then the base set, each with its effect mark, plan kinds on
   `plan_change`), the profile id, count against the turn limit, the context sent, and "Leave
   this view out". Suggestion chips with effect marks fill the "Here I can" and "Now looking at"
   cards and the slot above the prompt. A suggestion carries the mark of the strongest effect of
   its turn (ADR-0022 item 10). The context chip shows a selection only, removable.

## User stories

### US1: Two views, two tool sets (P1)

1. On the Inbox the context bar lists the inbox tools and the snooze and dismiss writes; on a VM
   page it lists the VM reads and plan kinds; the tool sets sent to the model differ (AC #1).
2. A route with no profile gets the base set and the bar says "base tools" (AC #3).

### US2: Context is ids, facts are re-read (P1)

1. Asking about an inbox item sends `{ profileId: "inbox.item", context: { itemId } }` only; the
   server reads the item through its service and cites it (AC #2). Extra keys are rejected.

### US3: UI intents act on the page (P1)

1. "Only show vm-example-03" on the Timeline: the model calls `ui.filter`; the page filters, the
   conversation shows the view action line with Undo, the page shows its own "Clear"; no server
   write and no audit write entry (AC #4).

### US4: Writes are scoped to the view (P1)

1. On the Inbox the model can request a snooze (Confirmation, TASK-93); on the plan page it
   cannot propose or write anything; a `plan_change` whose action is outside the view's kinds is
   refused.

## Requirements

- **FR-001** Contracts: profile id enum, per-profile context schemas, `ui-intent` part, turn
  request `{ profileId, context }`, answer `profileId` and `context`.
- **FR-002** Core: profile registry, tool-set resolution with the 15 limit, write scoping and
  plan-kind refusal, context readers, `ui.*` operations recorded not run, per-turn storage.
- **FR-003** API accepts and validates profile and context; maps `ui-intent` events.
- **FR-004** Web: routes export profile ids; panel reads the deepest; context bar "Tools here",
  suggestion chips with marks, context chip, "Leave this view out"; intent handlers on Inbox
  (select, filter), Timeline (filter, select), backups report (filter), and navigate everywhere;
  view action line with Undo and the page's own undo.
- **FR-005** UI: effect marks, suggestion chip, context chip (§4.9), with the `--bg-chip` /
  `--fg-muted` pair declared.
- **FR-006** The agent tool sets and the MCP golden are unchanged.

## Success criteria

- **SC-001** Card AC #1 to #4 pass as automated tests.
- **SC-002** Screens: the panel on the Inbox and on a VM page with "Tools here" expanded, a
  `ui.filter` on the Timeline with its action line, at 1440 px docked and 390 px sheet, light and
  dark, compared with `docs/design/product/confirmed/`.
- **SC-003** Existing tests, MCP golden and e2e pass.

## Out of scope

Profiles for views not yet built; the tool-choice eval (TASK-52); pass-through MCP (TASK-102).
