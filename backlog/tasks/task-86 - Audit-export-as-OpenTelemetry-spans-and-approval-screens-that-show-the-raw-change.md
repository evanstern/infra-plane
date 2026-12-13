---
id: TASK-86
title: >-
  Audit export as OpenTelemetry spans, and approval screens that show the raw
  change
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T18:01:47Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 85000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The audit log can be exported as OpenTelemetry GenAI spans (download for a range, and OTLP push when configured), derived from the hash-chained audit rows; and every approval surface shows the raw change beside any agent-written summary, with approval bound to the version shown. Spec 123, ADR-0111 (Proposed until Evan answers the two W5-OC-1 cards of 2026-12-13; built on the recommendations: OTLP push plus download; turn and plan traces, no text by default).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The audit log can be exported as OpenTelemetry GenAI spans, as a download for a range and as a push to a configured OTLP endpoint
- [x] #2 Spans are derived from the hash-chained audit rows and each names its row's seq and hash
- [x] #3 No prompt or answer text is exported; tool arguments only when content export is on
- [x] #4 Every approval surface shows the raw change from the stored plan beside any agent-written summary, and an approval is refused when the plan changed after it was shown
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 123 tasks T001-T008; one sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the plan page (the raw change always in view) and on the Audit page (export). The plan block in chat depends on the raw change section: a non-destructive plan is approvable in chat only once that section has been opened, a destructive plan only on the plan page (operator, decision 6) (docs/design/product/SPEC.md sections 8.1, 8.2). Uses the Diff view from TASK-101.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Semconv pinned v1.37.0 (not verified live: opentelemetry.io blocked from the container). T006 findings in spec 123 notes: approve already bound to planVersion (stale-version 409); added stored-plan labels, inbox raw-change evidence, 'Written by the agent' on agent runs. Extra: audit_export_reset, backfill setting (default false).

2026-12-13 17:45Z Evan picked OTLP push plus a file download, and turns and plans with no text by default; both match PR 144. ADR-0111 Accepted in the wave-5 close-out.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Audit export: spans projected from the hash-chained audit rows (OTel GenAI semconv v1.37.0, turn and plan traces, deterministic ids, seq+hash on every span, no text, args opt-in), OTLP/HTTP push adapter + fake behind AuditSpanExporterPort with cursor and settle window, download for a range from the Audit page, Settings > Audit export layered over IP_AUDIT_EXPORT_FILE. Approval guard: every surface labels the raw change as read from the stored plan; agent text marked. Spec 123, ADR-0111 Proposed until Evan answers the two cards.
<!-- SECTION:FINAL_SUMMARY:END -->
