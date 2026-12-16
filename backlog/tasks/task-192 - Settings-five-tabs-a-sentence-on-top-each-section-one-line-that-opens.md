---
id: TASK-192
title: 'Settings: five tabs, a sentence on top, each section one line that opens'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T06:21:20Z'
updated_date: '2026-12-16T19:54:05Z'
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
- [x] #1 Settings shows five tabs with the sections grouped as decided
- [x] #2 A section is one line with its state in words and opens in place
- [x] #3 Deep links into a section select its tab and open it
- [x] #4 Agent keys are a section under Access
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 163 (specs/163-settings-tabs). Lane D of the declutter build sweep. Phases: registry and shell; sections and agent keys; docs and e2e. One sonnet-implementer dispatch. Closes TASK-184.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
T001-T007 built. T008 screenshots not taken: the app needs the Docker compose stack (OIDC) to start, which the container lacks; CI e2e walks the page. pnpm check: 387/388 green, store-postgres needs Docker (CI proves it). Logs and Storage placed under Sources (decision card to Evan, recommended option).

CI e2e fix (mcp-gateway sign-in opens MCP servers; Models locators scoped to #models):
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Second e2e fix (judge check lives in Answer quality):
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

2026-12-16 19:53Z Evan confirmed by decision card: Logs and Storage stay under Sources (spec 163 D1).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Settings is five tabs (General, Access, Sources, Assistant, Alerts and audit) with a sentence on top; each section is one line with its state in words and opens in place; tabs carry attention counts; ?open=, #id and old anchors select the tab and open the section. Agent keys are a section under Access; /agent-keys redirects there; the Automation head link and the user-menu entry are gone (closes TASK-184). Spec 163.
<!-- SECTION:FINAL_SUMMARY:END -->
