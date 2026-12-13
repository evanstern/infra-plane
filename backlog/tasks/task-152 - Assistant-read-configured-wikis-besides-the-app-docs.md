---
id: TASK-152
title: 'Assistant: read configured wikis besides the app docs'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-13T04:42:50Z'
updated_date: '2026-12-13T06:37:01Z'
labels:
  - assistant
  - cited-qa
dependencies: []
priority: medium
ordinal: 142000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up of TASK-123 (spec 096, ADR-0081). The WikiPort and the wiki-folder adapter read any folder in the app-docs wiki format (front matter, [[wikilinks]], INDEX.md like the pdlc grounding wiki), but only the bundled app-docs wiki is wired. Let a deployment configure more wikis (for example a repository's grounding wiki or a homelab wiki) by config (IP_WIKIS) and in the app, each with a name, label, folder or repo path and version basis, so docs_index, docs_search and docs_read reach them and cite them as documents. Per Evan's rules: several adapters (a folder now; a git checkout or a forge later), a docs page per adapter, config schema-checked at startup.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A deployment can configure a second wiki by config and in the app, without a code change
- [x] #2 The docs tools list, search and read a configured wiki and cite its notes as documents with that wiki's version
- [x] #3 A malformed wiki is reported at startup and in Settings without blocking the others
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 121 (wave 5 lane A): IP_WIKIS_FILE + app records layered over it (host-access pattern, spec 064), wiki_list/set/remove, Settings Wikis section, demo fixture wiki, docs/wikis.md. One sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Deviations in specs/121-configured-wikis/deviations.md (generic records table, no migration; wiki_list gated on a non-bundled wiki; no demo eval case). Unrelated bug found: putHostAccess in apps/web/app/lib/api.ts sends POST to a PUT-only route.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Configured wikis: IP_WIKIS_FILE (schema-checked, errors name docs/wikis.md) plus app records layered over it, effective set rebuilt live; wiki_list/wiki_set/wiki_remove, /api/wikis (settings.manage under Cedar), Settings Wikis section, demo fixture wiki, e2e walk, docs/wikis.md, help note add-a-wiki. Spec 121.
<!-- SECTION:FINAL_SUMMARY:END -->
