---

task: TASK-158
title: Declutter, phase 6 — Settings is five tabs, and a section is one line that opens
date: 2026-12-16
status: Decided
decided-by: operator
---

# The Settings page

This is a product design decision, not an architecture decision, so it is not an ADR. It follows
the records of phases 1 to 5 (`task-158-declutter-*.md` in this folder).

## Decision

From phase 6, design round 1 ([brief](../design/declutter/phase-6/round-1/BRIEF.md),
[mock-up](../design/declutter/phase-6/round-1/index.html)) the operator confirmed the design as
drawn, with all four questions as recommended (decision card, 2026-12-16).

| Tab              | Sections                                                                             |
| ---------------- | ------------------------------------------------------------------------------------ |
| General          | Appearance, Realm                                                                    |
| Access           | People, Host access, Credentials, Agent keys, Agent runtimes                         |
| Sources          | Source of truth, Skipped disks, Wikis, Context engines, Adapter plugins, MCP servers |
| Assistant        | Models, Answer quality                                                               |
| Alerts and audit | Notifications, Expiry windows, Audit export                                          |

- One sentence on top says whether anything in Settings needs attention.
- A section is one line: its name, where it stands in words, and a mark only when something is
  wrong or was just checked. It opens in place to its tables and forms.
- A tab carries a count when a section in it needs attention.

## The four answers

| #   | Question                                                         | Answer                                                                                      |
| --- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Q1  | Five tabs in place of seventeen stacked cards, grouped as above? | Yes                                                                                         |
| Q2  | Is a section one line that opens in place?                       | Yes. Not a page of its own for each section                                                 |
| Q3  | Does a row keep only what identifies it and its state?           | Yes, with the rest in Edit, as drawn for Host access. Applied to each section at build time |
| Q4  | Do the Audit and Secrets pages stay as built?                    | Yes. The audit log is a search tool; a wide table with filters suits it                     |

## What stays as built

- What each section configures, its forms and its validation.
- A member who is not an owner sees Appearance only.
- The Audit and Secrets pages.

## What the build inherits

| Card     | Builds                                                                                | Needs first |
| -------- | ------------------------------------------------------------------------------------- | ----------- |
| TASK-192 | The five tabs, the sentence, sections as one line that opens; agent keys under Access | —           |
| TASK-193 | Rows cut to identity and state inside each section, starting with Host access (Q3)    | TASK-192    |

TASK-184 (agent keys reached from Settings, from phase 3) is covered by TASK-192.

## Next

Phase 7 of the run-through ([PHASES.md](../design/declutter/PHASES.md)): the Inbox, the Timeline,
incidents and the assistant panel.
