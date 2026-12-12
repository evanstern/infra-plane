---
id: TASK-37
title: Type the plan task-log stream from the contract package
status: Done
assignee:
  - '@claude'
created_date: '2026-12-10T20:52:28Z'
updated_date: '2026-12-12T02:19:31Z'
labels:
  - contracts
  - web
dependencies: []
priority: low
ordinal: 36000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in TASK-32: the plan task-log SSE events (line, truncated, end) read in apps/web/app/routes/plans.$id.tsx are still hand-typed and cast; they are neither an API response body nor a Q&A event, so spec 025 did not cover them. Add schemas to packages/contracts and validate frames as the Q&A stream does (ADR-0021).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The plan task-log frames (line, truncated, end) and the workload log end frame have contract schemas, tested with good and bad frames
- [x] #2 The server builds those frames from the schemas, proven by a test that parses every frame
- [x] #3 The plan page and stack logs parse frames with the schemas; no cast of stream data remains; malformed frames are skipped
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 051 (specs/051-typed-log-streams): contract schemas for the plan task-log line/truncated/end frames and the workload log end frame; server frames typed from them; web parses with safeParse. One sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): No new screen. The typed stream feeds the plan page's task log on apply (docs/design/product/SPEC.md section 8.1 and 14.4). No design-system additions.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
The workload end schema {code?} also types the workload error frame (shared handler). The plan page's end handler ends the stream without parsing (D3).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Typed log streams (spec 051): contract schemas for the plan task-log line, truncated and end frames and the workload log end/error frame; the server builds frames from them; the plan page and stack logs parse with safeParse and skip malformed frames; a test forbids casts of event data in apps/web/app. Wire unchanged. pnpm check 150/151 (store-postgres no-Docker baseline).
<!-- SECTION:FINAL_SUMMARY:END -->
