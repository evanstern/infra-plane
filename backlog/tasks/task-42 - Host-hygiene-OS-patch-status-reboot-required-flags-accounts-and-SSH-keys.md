---
id: TASK-42
title: 'Host hygiene: OS patch status, reboot-required flags, accounts and SSH keys'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T00:55:35Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-38
ordinal: 41000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Each VM shows pending patches, whether it needs a reboot, and which accounts and SSH keys it holds.

**Scope (from the design research feature map):**
- OS patch status per VM, reboot-required flags, patch windows (H4).
- Legacy-account and SSH-key audit across VMs (H7).

**Builds on:** the hypervisor inventory and the write gate (patching is a gated write).

**New ports or adapters:** a host-agent or remote-execution adapter.

**Open questions for the spec:**
- Agentless (SSH) or agent-based collection.
- Whether patching itself is in this slice or a later one.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A host-facts port with fake and SSH adapters collects patches, reboot flag, accounts and SSH keys, read-only, secrets named by environment variables only
- [x] #2 Collection runs as the hygiene.collect scheduler job; one failing host does not fail the run
- [x] #3 The Hygiene state family is in the state table and the token check passes
- [x] #4 VM and node Health tabs show a hygiene section; the Hygiene report lists hosts and a cross-host key table
- [x] #5 Security updates or a pending reboot raise a hygiene.attention inbox item that clears when fixed
- [x] #6 No key body, password hash or secret appears in any record, log or response
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/048-host-hygiene (D1-D8; operator: agentless SSH, report only). Phase 1 T001-T002 port, adapters, config; phase 2 T003-T004 core, job, inbox, operations, API; phase 3 T005-T009 state family, web, e2e, screenshots, check. Branch based on TASK-38 until PR 55 merges.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as the hygiene section of the Health tab on VM and node pages, the host section of the Hygiene report, and an inbox item kind under When you can (docs/design/product/SPEC.md sections 6.2, 7.2, 7.3). Needs a state family this design does not define; propose it in this card's spec (docs/design/design-system/additions-proposal.md section 5).

Operator 2026-12-11 (decision cards): collection agentless over SSH (host-access port, SSH adapter, read-only account, key via deployment config); report only, patching is a later card.

Phase 1 (T001-T002) done: 11dd04a, 07fc65f. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Merge of TASK-38 branch + main; host-facts ADR renumbered to 0029 (50e77e9). Phase 2 (T003-T004) done: 430f0a7, 9a1daab. Retention is a 30-slot ring per target (store has no delete). Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 3 (T005-T009) done: d7a578c..dc60d11. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Main merge (TASK-38, TASK-54): 3a01452; gallery count 68. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Follow-up card TASK-103 (patch a VM through a gated plan), per the operator's report-only answer.

CI gitleaks fix: fake key and secret test values built at runtime (2955b5a). Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

CI gitleaks fix 2: commit-pinned fingerprints for the two removed fake values in branch history (bbf1b4a), per the TASK-9 precedent. Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Follow-up card renumbered: the patching card is TASK-104, not TASK-103 (lane D's PR 59 took TASK-103 first).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Host hygiene (spec 048), report only, collected agentless over SSH (operator answers). HostFactsPort (ADR-0029) with host-fake and host-ssh (ssh2, strict known-hosts, one fixed read-only collector, optional sudo rule for the collector only; key bodies and hashes never kept). IP_HYGIENE_HOSTS_FILE (secrets named by env vars) and IP_HYGIENE=fake. hygiene.collect scheduler job (record; 4 parallel; partial failure tolerated; 30-slot ring per target). Hygiene state family (5 states), Health-tab hygiene section on VM and node pages, /estate/reports/hygiene with hosts and a cross-host SSH key table, inbox kind hygiene.attention, read operations get_host_hygiene and list_host_hygiene. pnpm check 142/143 (store-postgres no-Docker baseline); e2e/hygiene.spec.ts proven in CI. Patching is TASK-104.
<!-- SECTION:FINAL_SUMMARY:END -->
