# Feature Specification: Settings in five tabs, a section is one line that opens

**Feature branch:** `task-192-wip` · **Card:** TASK-192 (closes TASK-184) · **Spec:** 163
**Status:** Ready. Design settled by `docs/decisions/task-158-declutter-settings.md` (phase 6 of
the declutter pass); mock-up `docs/design/declutter/phase-6/round-1/index.html`. Rules every card
inherits: `docs/design/declutter/PHASES.md`.

## Context

Settings (`apps/web/app/routes/settings.tsx`) stacks twenty cards, each with its tables and forms
open, and nothing says which needs attention. The operator decided: five tabs, one sentence on
top, and a section that is one line (name, state in words, a mark only when something is wrong or
was just checked) which opens in place. Agent keys, today a page of its own, become a section.

The row cut inside each section (TASK-193) is not part of this card: a section's body is what it
is today, minus its card frame and title.

## Design decisions

- **D1. Tabs and sections.** In this order (ids in brackets):

  | Tab (id)                    | Sections (id)                                                                                                                                                                  |
  | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | General (`general`)         | Appearance (`appearance`), Realm (`realm`)                                                                                                                                     |
  | Access (`access`)           | People (`people`), Host access (`host-access`), Credentials (`credentials`), Agent keys (`agent-keys`), Agent runtimes (`agent-runtimes`)                                     |
  | Sources (`sources`)         | Source of truth (`source-of-truth`), Skipped disks (`skipped-disks`), Wikis (`wikis`), Context engines (`context-engines`), Adapter plugins (`adapter-plugins`), MCP servers (`mcp-servers`), Logs (`logs`), Storage (`storage`) |
  | Assistant (`assistant`)     | Models (`models`), Answer quality (`answer-quality`)                                                                                                                           |
  | Alerts and audit (`alerts`) | Notifications (`notifications`), Expiry windows (`expiry-windows`), Audit export (`audit-export`)                                                                              |

  Logs and Storage were not drawn in the mock-up; they go under Sources (orchestrator's
  recommendation, asked of the operator by decision card; moving them is one line in the registry).
  "People and access" is renamed "People"; "Discovery and source of truth" is renamed "Source of
  truth". The grouping lives in one registry, `apps/web/app/lib/settings-sections.ts`.

- **D2. The section row.** A disclosure: `<h2>` holding a `<button aria-expanded aria-controls>`
  with the section's name, its state sentence (muted), and its mark. The body is a region
  (`role="region"`, labelled by the button) under the row. Sections start closed. More than one
  may be open. The wrapper keeps the section's existing `data-testid` (and `id` = the section id).
  The body stays mounted when closed (`hidden`), so each section loads its data as today and can
  report its state.

- **D3. Each section declares its state.** A context, `useSettingsSectionStatus()`, gives each
  section body a setter `{ state: string; attention: boolean; mark?: "ok" | "fail" | "checked" }`.
  State is a sentence in words, built from data the section already loads, in the mock-up's voice
  ("3 hosts. 1 has an account that cannot sign in."; "2 wikis, no problems."; "Not set up.").
  Until a section reports, its state reads "Loading…". A section whose read failed reports
  `attention: true`, mark `fail`, state "Could not be read.". Attention is set only where the data
  already says something is wrong: a failed host test, a problem on a wiki or plugin, an
  unreachable runtime or MCP server, a failed notifier delivery, a provider whose test failed, a
  credential past its expiry window, a log store error, a storage probe failure. Mark `ok` only
  where the section holds a check that passed; `checked` for a test run in this visit. No mark
  otherwise.

- **D4. The sentence on top.** Under the `<h1>`, one sentence (`data-slot="settings-brief"`):
  "Everything is in order." when no section needs attention; otherwise it names the sections that
  do, in tab order, joined in words: "Everything is in order except Host access." or "Everything
  is in order except Host access, Wikis and Models." While any section is still loading it reads
  "Checking the settings…".

- **D5. Tab counts.** A tab label carries a count badge (number of its sections with attention)
  when that count is above zero, with an accessible name "Access, 1 needs attention".

- **D6. Tabs and URLs.** WAI-ARIA tabs (`role="tablist"` labelled "Settings groups", `role="tab"`,
  `aria-selected`, arrow-key moves, `role="tabpanel"`). All five panels stay mounted (hidden when
  not selected) so states and counts are known on load. The selected tab is `?tab=<id>` (updated
  with `replace`). Deep links: `?open=<section-id>` selects that section's tab and opens it and
  scrolls it into view; `#<section-id>` does the same; the old anchors `#plugins` map to
  `adapter-plugins`. With no `tab` or `open`, the page opens on the first tab with attention, else
  General. An unknown id is ignored.

- **D7. Agent keys.** The body of `routes/agent-keys.tsx` moves to
  `components/settings/agent-keys-section.tsx` (same behaviour, its `<h1>` dropped). The
  `/agent-keys` route becomes a redirect (loader, 302) to `/settings?open=agent-keys`. The Agents
  (Automation) page head drops its "Agent keys" link (TASK-184 AC2). The user menu drops its
  "Agent keys" entry; `/agent-keys` stays in `app-pages.ts` only if a test or the redirect needs it.

- **D8. Not an owner.** A member who is not an owner sees no tabs and no sentence: the `<h1>`, the
  Appearance section open, and the existing owner-only note. As today.

- **D9. What stays.** Each section's forms, tables, validation, dialogs and API calls are
  unchanged. Only the card frame (`Card`/`CardHeader`/`CardTitle`) and the `<h2>` title of each
  section are removed, since the row carries them. Dialog titles inside sections stay.

## Success criteria

- **SC1** The page shows five tabs with the sections as in D1, in order (unit test over the
  registry and a render test).
- **SC2** A section is one line with its state in words; activating it shows its body; it starts
  closed; `aria-expanded` follows (web test).
- **SC3** A section reporting attention puts a count on its tab and names it in the sentence; with
  none, the sentence reads "Everything is in order." (web test).
- **SC4** `?open=host-access`, `#host-access` and `#plugins` select the right tab and open the
  section; `?tab=sources` selects Sources; the default tab follows D6 (web test).
- **SC5** Agent keys are a section under Access; `/agent-keys` redirects to
  `/settings?open=agent-keys`; the Agents page head and the user menu no longer link to it.
- **SC6** A non-owner sees Appearance only and the owner-only note.
- **SC7** e2e specs that visit Settings open the section they check (via `?open=`) and pass;
  `e2e` covering agent keys follows the redirect. No test is skipped.
- **SC8** `docs/help/settings.md` describes the tabs and where each section is;
  `docs/help` notes that say "Under X" in Settings say which tab.
