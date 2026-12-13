---
id: TASK-146
title: 'Tests: no clock time bombs (injected clock everywhere, shifted-clock CI job)'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T12:25:44Z'
updated_date: '2026-12-13T03:36:27Z'
labels:
  - testing
  - ci
  - hygiene
dependencies: []
ordinal: 137000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Two tests went red on main on 2026-12-12 once real time passed their pinned clock plus a short deadline: packages/llm-fake/test/log-drafts.test.ts (fixed in PR 91) and apps/server/test/drift-check-redaction.test.ts (fixed in lane A's PR 98). Both pin the test clock, while a fake or adapter compares a deadline with the real Date.now(). A sweep of main d54de4a with a require-shim that moves every no-argument new Date() and Date.now() 2 hours ahead (NODE_OPTIONS=--require <shim>, which subclasses Date and overrides now()) failed 49 test files: core and server qa-*, gate-apply/storage/workload, eval-*, image-updates-propose, provisioning-proposer, settings/plans/review APIs, and one store-memory file. Not every one is a real bomb; many likely share one cause, where store-memory or the fakes read real time for leases and deadlines instead of the injected clock. Fix the cause once (fakes and stores take the injected clock), then guard it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Fakes (llm-fake, iac-fake, deploy fakes) and store-memory compare deadlines and leases with the injected clock, never Date.now(), or the tests pass deadlines derived from real time
- [x] #2 The full test suite passes with the clock shifted +2 h and +3 days by a checked-in shim (scripts/clock-shift.cjs)
- [x] #3 A CI job runs the unit tests with the shifted clock, so a new time bomb fails at PR time
- [x] #4 docs (testing notes) say how to pin a clock without creating a bomb
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/104-no-clock-time-bombs: clock-shift shim, injected clock in stores and fakes, fix remaining red files, CI clock-shift job (+2 h, +3 days), docs/testing.md.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Unit suite (turbo test --force, 163 tasks) unshifted, +2 h and +3 days: 672 files / 8001 tests pass each. Only real bomb: expiry-tls tls.test.ts (cert days vs Date.now()). Follow-up idea: core gate-iac, gate-network, gate-stack, vm-transcodes, secrets build deadlines from Date.now() (none fail at +3 days).

Dispatch: tier=haiku pinned=haiku served=claude-haiku-5-5

CI on PR 129 hit a leaked Radix HoverCard timer in apps/web/test/reports.test.tsx (window is not defined after teardown); fixed in bb5fd79f. Candidate: qa-conversation.test.tsx ~668 leaves an S1 close timer pending the same way.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
scripts/clock-shift.cjs (Proxy over Date, CLOCK_SHIFT_MS) shifts no-arg time; fakes (dns, proxy, image-updates, media, deploy, iac, llm, notifier, secrets, drill) take an injected clock; expiry-tls test uses unshifted time for real certs. CI job 'clock shift' runs unit tests at +2 h and +3 days; turbo hashes CLOCK_SHIFT_MS/NODE_OPTIONS. docs/testing.md explains pinning a clock without a bomb. pnpm check 332/332.
<!-- SECTION:FINAL_SUMMARY:END -->
