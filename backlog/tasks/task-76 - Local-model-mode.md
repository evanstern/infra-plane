---
id: TASK-76
title: Local-model mode
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T22:20:30Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 75000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A privacy-sensitive deployment runs with local models only, and each model role (answer, judge, tools, draft) can use its own provider and model. Spec 122, ADR-0110 (Proposed until Evan answers the three W5-OC-1 cards of 2026-12-13; built on the recommendations: one OpenAI-compatible adapter with presets and a tool-calling probe; local-only locks model providers to private addresses, plus an off-LAN report; per-role models, judge checked by eval and warned below a bar).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A deployment can run every model role on local providers, with localOnly refusing any provider that is not on a private address
- [x] #2 Each role (answer, judge, tools, draft) can use its own provider and model, set in the app and by config
- [x] #3 A model without tool calling is detected and the assistant falls back to retrieve-then-answer with the panel saying tools are not available
- [x] #4 The judge's agreement on the calibration cases is measured and shown, with a warning below the configured bar
- [x] #5 Settings lists which configured integrations send data off the LAN
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 122 tasks T001-T008; one sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in Settings under models, and as two assistant panel states: model unavailable, and a model without tool calling (docs/design/product/SPEC.md sections 11.14, 14.5). No design-system additions.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Deviations (implementer): fourth write op model_local_only_set; judge check lives in the model service (/api/models/judge-check); provider Undo removes the app record; no model configured = no service (can't add providers in-app from empty); new SPEC 11.14 'Tools not available' context bar; demo compose uses IP_LLM_FILE with local-fake and cloud-fake. ADR-0110 Proposed until Evan answers the three cards.

2026-12-13 22:19Z Evan: "Go with your recs" on all three cards (OpenAI-compatible with presets; local-only locks models only; roles with judge checked by eval). Matches PR 142. ADR-0110 Accepted.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Model providers and roles (answer, judge, tools, draft) from IP_LLM_FILE (realm section) with app records layered over it; old IP_LLM_* variables = provider default. OpenAI-compatible adapter with presets and a tool-calling probe; localOnly locks providers to private addresses at start, save and call; off-LAN report; judge check with IP_JUDGE_MIN_AGREEMENT (default 0.9) warns below the bar; Settings > Models; 'Tools not available' panel state. Spec 122, ADR-0110 Proposed until Evan answers the three cards.
<!-- SECTION:FINAL_SUMMARY:END -->
