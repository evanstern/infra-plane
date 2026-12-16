# Feature Specification: The incident page is a brief, the fix in place, and tabs

**Feature branch:** `task-194-wip` · **Card:** TASK-194 · **Spec:** 165
**Status:** Ready; build waits on TASK-177 (the phase 2 plan block). Design settled by
`docs/decisions/task-158-declutter-incident.md` and the mock-up
`docs/design/declutter/phase-7/round-1/index.html`. Shared rules: `docs/design/declutter/PHASES.md`.
The plan block's behaviour comes from `docs/decisions/task-158-declutter-plans-elsewhere.md`
(TASK-177).

## Context

The incident page (`apps/web/app/components/incidents/incident-view.tsx`) is one long page of
stacked sections: Resolution, Evidence with Members, Timeline, Notes with its form, Plans (each a
bare id, a button per VM, a link form), Postmortem. The operator decided: a brief on top, the
fixing plan as its block with its buttons, four tabs opening on What happened, notes as entries
of What happened, and Members behind a link on Evidence.

## Design decisions

- **D1. The brief.** At the top, in this order:
  - the title (`<h1>`), the state in words with its badge and the severity;
  - one sentence on where the incident stands, built from the view's data, no AI (rules below);
  - three facts in a row: **Touches** (the entities, as links; "and N more" past three),
    **Since** (declared time, relative and absolute), **Now** (the newest evidence row's fact and
    its source; "No reading yet." when there is none);
  - the buttons of the state (Acknowledge, Resolve, Reopen, Write postmortem…), as today.

  The sentence: open, not acknowledged: "Declared <rel> by <actor>; nobody has picked it up.";
  acknowledged: "<actor> is on it since <rel>." plus, when a linked plan waits for approval, " A
  plan to fix it waits for you."; resolved: "Resolved <rel> by <actor>: <resolution text, first
  sentence>."; with a filed postmortem: "Resolved <rel>. The postmortem is filed." A helper
  `incidentBrief(view, plans)` in `apps/web/app/lib/incidents.ts` builds it, with unit tests.

- **D2. The plan that would fix it.** Under the brief, each linked plan that is waiting for
  approval or approved and not run is shown as the phase 2 plan block (the component TASK-177
  builds from `packages/ui` `plan-block.tsx`; reuse it, with its states and buttons, do not fork
  it). A non-destructive plan is approved, and once approved run, from the block, as in chat. A
  destructive plan's block has no approve or run control and links to its own page (Q3). The
  plan's data is read with the client the chat block already uses. With more than one such plan,
  the newest shows and a line "2 more plans wait — see Plans" switches to the Plans tab. When no
  plan waits, nothing shows here.

- **D3. Tabs.** `SectionTabs` (`packages/ui` `ds/section-tabs.tsx`, `hashSync` on), label
  "Incident sections", opening on What happened:
  - **What happened** (`#what-happened`): the incident's events and its members' events (today's
    Timeline section) with notes merged in as entries (D4), oldest first, then the add-a-note form
    under the list. The Resolution text is the `resolved` entry's body, not a section.
  - **Evidence** (`#evidence`): the evidence rows, as today, then a link-button "Change what
    belongs to this incident" that opens today's Members list and its form in a dialog.
  - **Plans** (`#plans`): every linked plan as a one-line row (the plan's title from its brief,
    its state in words, a link to its page), the link-a-plan form, and today's per-VM buttons.
    Count badge = plans waiting for approval.
  - **Postmortem** (`#postmortem`): today's postmortem editor and filing, unchanged. Shown in
    every state; before resolve it says "Write the postmortem once the incident is resolved."
    and keeps the editor's own rules for drafts.

- **D4. Notes in the timeline.** A note renders as a timeline entry (the existing timeline row
  component, kind `note`, the author and time, the text in full, and the note's Remove action
  where the note can be removed today). Entries sort by time; a note and an event at the same
  time keep the note after the event. If the view's `events` already carry the `note` events,
  render those and drop the duplicate (match on note id or time + actor + text). The separate
  Notes section and its heading go; the form "Add a note" sits under the list.

- **D5. What stays.** The incident API, contracts and actions; the Inbox, the Timeline page and
  the assistant panel (Q4); the declare dialog; the postmortem editor. `docs/help/incident-page.md`,
  `resolve-an-incident.md` and `declare-an-incident.md` are updated where they name sections.
  SPEC.md's incident page section is amended if it lists the stacked sections.

## Success criteria

- **SC1** The page shows the brief (title, state, sentence, three facts, buttons) and four tabs,
  opening on What happened; `#plans` opens Plans (web tests).
- **SC2** The brief's sentence matches each state in D1 (unit tests of `incidentBrief`).
- **SC3** A note appears as a timeline entry in time order, once; the Notes section is gone; a
  note added through the form appears in the list (web test).
- **SC4** A linked plan waiting for approval shows as its block above the tabs; a
  non-destructive one is approved there; a destructive one has no approve control and links to
  its page (web tests with the plan client mocked).
- **SC5** Members are reached from Evidence through "Change what belongs to this incident".
- **SC6** e2e incident walks open the tab they check; no test skipped.
- **SC7** Screens at 1440 and 390, light and dark, if the app can be started; else stated.
