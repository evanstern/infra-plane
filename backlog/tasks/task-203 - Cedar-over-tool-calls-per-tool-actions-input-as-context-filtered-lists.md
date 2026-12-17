---
id: TASK-203
title: 'Cedar over tool calls: per-tool actions, input as context, filtered lists'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:37Z'
updated_date: '2026-12-17T06:54:33Z'
labels:
  - agent-gateway
  - stage-2
  - policy
dependencies:
  - TASK-201
priority: high
ordinal: 181000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Generate one Cedar action per tool from the operation registry, pass the validated tool input as context.input and turn taint as context, filter tools/list by policy, and add a log-only mode for new policies. Amends ADR-0100.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Policies can name a tool and read its arguments
- [x] #2 tools/list shows only the tools a caller may call
- [x] #3 A policy in log-only mode records would-deny decisions without blocking
- [x] #4 Decisions name the deciding policy ids in audit and spans
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0133 (Proposed, operator to accept) + spec 172 (specs/172-cedar-tool-calls). Dispatch sonnet-implementer. Gate, PR, merge on green once ADR-0133 is accepted.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; subagent transcripts are not readable on this host.)
ADR-0133 accepted by Evan 2026-12-17 05:55Z (decision card). Deviations in specs/172-cedar-tool-calls/deviations.md; notably list filtering hides a tool only on a forbid or tier (probe grant), and under cedar tiers now also apply to raw gateway calls. Local gate after merging main: 394/395, only store-postgres (docker).

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
(deny-list fix: example VM id replaced with a placeholder; served= from the report.)

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
(clock-shift CI failed on a pre-existing race in apps/web/test/health-report.test.tsx: synchronous getByText after a tab click; fixed with findByText. Main was green on the same test, the race shows under load.)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Cedar decides each tool call with action tool:<id> inside its coarse group, typed context.input from the zod schema, and context.taint (clean until TASK-202). base.cedar uses in; start-up refuses == on a coarse action. Pass-through tools use ext.read/ext.change with server and tool; the gateway decides tools/call and filters tools/list through GatewayPolicyPort. @mode("log-only") policies write authz.would_deny instead of blocking. Audit rows and spans carry the deciding policy ids. Help page write-a-policy.md.
<!-- SECTION:FINAL_SUMMARY:END -->
