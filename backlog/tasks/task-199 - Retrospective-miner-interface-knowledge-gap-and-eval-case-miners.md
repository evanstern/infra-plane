---
id: TASK-199
title: 'Retrospective: miner interface, knowledge-gap and eval-case miners'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:24Z'
updated_date: '2026-12-17T11:50:51Z'
labels:
  - agent-gateway
  - stage-1
  - retrospective
dependencies:
  - TASK-196
priority: medium
ordinal: 177000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A core job reads a window of audit rows through the record store and proposes knowledge back. Code finds the patterns; the draft model role only words them. Every proposal cites its audit rows by sequence number and hash. Proposals land in the Inbox as a weekly retrospective; tainted ones always need confirmation and are screened. First miners: knowledge gaps (abstained or unsupported answers grouped by topic) and eval cases (failed answers and rejected tool turns).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A RetrospectiveMiner interface exists, miners on or off in config
- [x] #2 Knowledge-gap and eval-case miners propose Inbox items that cite audit rows by seq and hash
- [x] #3 Accepting an eval-case proposal adds a draft golden case
- [x] #4 Proposals from tainted turns always wait for confirmation
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 177 (specs/177-retrospective-miners), cut from TASK-198's branch (uses eval-case-draft). Dispatch sonnet-implementer. PR after 198.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Second dispatch built the review page /retrospective/:id and Settings > Assistant > Weekly retrospective 'Run now' (T008). Third merged main (202, 200, 198) and wired the guard: screenProposal at stage memory, turnTainted from audit-row taint (T009).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Retrospective miners (spec 177): RetrospectiveMiner interface with IP_RETRO_* config; a weekly run over a chain-verified audit window (Run now in Settings) files one Inbox item. Knowledge-gap miner proposes a research item; eval-case miner proposes an eval-case-draft. Proposals cite audit rows by seq and hash, are worded by the draft role with a template fallback, screened by the guard at stage memory, and tainted when a source turn was tainted; tainted proposals need opening before Accept. Review page /retrospective/:id. Docs: help note, per-miner pages, layer pages; deviations in specs/177-retrospective-miners.
<!-- SECTION:FINAL_SUMMARY:END -->
