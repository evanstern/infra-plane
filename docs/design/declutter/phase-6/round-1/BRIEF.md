# Declutter, phase 6, design round 1: the Settings page

Task: TASK-158. Phases 1 to 5 are decided (`docs/decisions/task-158-declutter-*.md`).

## What is true today

- **Settings** (`apps/web/app/routes/settings.tsx`, `components/settings/`) is one page of
  seventeen cards, stacked, each with its tables and forms open: Appearance, People and access,
  Host access, Credentials, Skipped disks, MCP servers, Notifications, Expiry windows, Discovery
  and source of truth, Agent runtimes, Adapter plugins, Context engines, Models, Wikis, Audit
  export, Answer quality, Realm. Nothing on the page says which of them needs attention.
- **Host access** is a table of eight columns: the entity, its address, four account names, a
  status as text, and Test, Edit and Remove on every row. The live test of 2026-12-16 found the
  test's result hard to read; a clear pass or fail is carded on main as a fix.
- **Agent keys** is a page of its own, linked from Automation. Phase 3 moved it to Settings.
- **Audit** is a log: a filter form of seven fields and a table of nine columns. **Secrets** is a
  short list. Neither is part of this round.

## What this round draws

One design. The page is drawn twice, whole: **as proposed** and **as it is today**. In the "as it
is today" drawing the first three cards are drawn in full and the other fourteen short, as a title
and what the card holds, and the drawing says so.

- **Five tabs**: General (Appearance, Realm); Access (People, Host access, Credentials, Agent
  keys, Agent runtimes); Sources (Source of truth, Skipped disks, Wikis, Context engines, Adapter
  plugins, MCP servers); Assistant (Models, Answer quality); Alerts and audit (Notifications,
  Expiry windows, Audit export).
- **One sentence on top** saying whether anything in Settings needs attention.
- **A section is one line**: its name, where it stands in words, and a mark only when something is
  wrong or was just checked. It opens in place to its tables and forms. A tab carries a count when
  a section in it needs attention.
- **Inside Host access**, a host is one line with a clear pass or fail in words. Its address, its
  four accounts and Remove are in Edit. "Test all" is new.

## Questions for the operator

- **Q1.** Five tabs in place of seventeen stacked cards, grouped as above? (Recommended: yes. The
  grouping is the part most worth changing if it reads wrong.)
- **Q2.** Is a section one line that opens in place? (Recommended: yes. The other way gives each
  section a page of its own, which costs a page load for every look.)
- **Q3.** Inside a section, does a row keep only what identifies it and its state, with the rest
  in Edit, as drawn for Host access? (Recommended: yes, applied to each section at build time.)
- **Q4.** Do the Audit and Secrets pages stay as built in this pass? (Recommended: yes. The audit
  log is a search tool, and a wide table with filters suits it.)
