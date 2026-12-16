---
id: TASK-192
title: 'Settings: five tabs, a sentence on top, each section one line that opens'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T06:21:20Z'
updated_date: '2026-12-16T16:54:57Z'
labels:
  - declutter
dependencies: []
ordinal: 170000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Settings page groups its seventeen sections under five tabs (Q1): General (Appearance, Realm); Access (People, Host access, Credentials, Agent keys, Agent runtimes); Sources (Source of truth, Skipped disks, Wikis, Context engines, Adapter plugins, MCP servers); Assistant (Models, Answer quality); Alerts and audit (Notifications, Expiry windows, Audit export). One sentence on top says whether anything needs attention. A section is one line: its name, where it stands in words, a mark only when something is wrong or was just checked; it opens in place to its tables and forms (Q2). A tab carries a count when a section in it needs attention. Each section declares its one-line state. Existing anchors and deep links into Settings select the tab and open the section. A member who is not an owner sees General only, as today. Agent keys become a section under Access (this covers TASK-184). Decision: docs/decisions/task-158-declutter-settings.md. Mock-up: docs/design/declutter/phase-6/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Settings shows five tabs with the sections grouped as decided
- [ ] #2 A section is one line with its state in words and opens in place
- [ ] #3 Deep links into a section select its tab and open it
- [ ] #4 Agent keys are a section under Access
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 163 (specs/163-settings-tabs). Lane D of the declutter build sweep. Phases: registry and shell; sections and agent keys; docs and e2e. One sonnet-implementer dispatch. Closes TASK-184.
<!-- SECTION:PLAN:END -->
