---
id: TASK-44
title: Secret inventory and rotation tracking (names only, never values)
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T03:39:53Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-45
ordinal: 43000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sees which secrets each stack references, their age and last rotation, and the rotation runbook. No secret value ever reaches the UI or the LLM.

**Scope (from the design research feature map):**
- Secret inventory and rotation tracking (H11).
- Secret-reference coverage per stack (D6).

**Builds on:** the container inventory (TASK-45); ADR-0002 (no site data in the repo).

**New ports or adapters:** a secrets-manager adapter that reads metadata only.

**Open questions for the spec:**
- Which secrets managers to support first.
- Relation to the secrets broker (TASK-72).

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1: strict no-value contracts, secret-source port and contract suite
- [x] #2 Phase 2: fake, vaultwarden (bw serve) and stack-refs adapters
- [x] #3 Phase 3: inventory service, list_secrets, inbox kind, config, routes, redaction test
- [x] #4 Phase 4: /secrets page, Secrets tab, Secret family
- [x] #5 Phase 5: e2e and docs per adapter; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec set at specs/057-secret-inventory (orchestrator-authored on the operator's 2026-12-12 answer 'Yes, all four'). Builds after TASK-48 merges (stack-refs reads desired-state sources). One sonnet-implementer per phase group.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Secrets tab of stack and service pages, on the Secrets page in the user menu, and as an inbox item kind 'rotation overdue' under When you can. Names, age and rotation only, never a value (docs/design/product/SPEC.md sections 6.2, 7.2, 12). Needs a state family this design does not define; propose it in this card's spec (docs/design/design-system/additions-proposal.md section 5).

Spec: specs/057-secret-inventory. Operator 2026-12-12 01:13Z: 'Yes, all four' (stack references, Vaultwarden metadata opt-in, fake; separate from the TASK-72 broker).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
T001-T004 (9881de6..593d432), deviations D1-D9; bw serve response shape is an assumption (D6) to verify before any live run.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phases 3-4 (T005-T008) and 5-6 (T009-T012) dispatched to sonnet; deviations D10-D24. e2e run against the dev server here (no Docker daemon); CI runs it on the demo compose.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Secret inventory by name (spec 057). A secret-source port with adapters chosen in a sources file (IP_SECRETS_FILE): stack-refs lists the secret names stacks reference (env keys matching patterns, env_file, compose secrets, secret paths) through the desired-state sources, vaultwarden reads item metadata through bw serve (opt in), fake is the demo (IP_SECRETS=fake). An inventory service maps references to manager entries, applies rotation rules and flags overdue, due, unmanaged and unknown. list_secrets for agents, a secret.rotation-overdue Inbox kind, GET /api/secrets, a /secrets page from the user menu, a Secrets tab on stacks and services, the Secret status family and a secrets assist profile that refuses value requests. No value is ever read, stored, logged or returned; a redaction test covers the service, API, operation, Inbox, audit log and console. docs/secrets.md has every key, an example and a verify step per adapter.
<!-- SECTION:FINAL_SUMMARY:END -->
