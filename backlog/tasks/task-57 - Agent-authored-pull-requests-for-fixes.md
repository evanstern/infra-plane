---
id: TASK-57
title: Agent-authored pull requests for fixes
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T14:50:43Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-3
dependencies:
  - TASK-54
  - TASK-53
ordinal: 56000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Agents propose config, docs and re-pin fixes as pull requests that go through normal review.

**Scope (from the design research feature map):**
- Agent-authored PRs (AG7).

**Builds on:** the agent-runtime port (TASK-54) and the forge adapter (TASK-53).

**Open questions for the spec:**
- Which repos an agent may open PRs against.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as rows on the run page and on the Timeline. A pull request is reviewed in the forge and is not an inbox item (docs/design/product/SPEC.md sections 10, 14.4). No design-system additions.

Claimed by lane D (thread Build alerts, storage, logs and console). Spec 117 (specs/117-agent-fix-pull-requests), ADR-0073. Open question (which repos) put to Evan by decision card 2026-12-12; building on the recommended option: own list IP_AGENT_PR_REPOS, narrowed per agent key.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
