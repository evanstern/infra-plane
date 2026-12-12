---
id: TASK-105
title: 'Restore drills: database and app checks'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T01:31:16Z'
updated_date: '2026-12-12T11:54:14Z'
labels:
  - roadmap
  - slice
dependencies:
  - TASK-40
ordinal: 103000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A drill can also run per-subject database queries and app health checks against the restored, isolated target, as declared checks in IP_DRILLS_FILE.

**Builds on:** TASK-40 (spec 049). Operator answer 2026-12-12: the first version passes on boot, the guest agent and declared file checks; database and app checks come later.

**Open questions for the spec:** how checks reach an isolated VM (guest agent exec only); the check definition format; secrets for database checks (Vaultwarden via deployment config).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A drill runs declared command, http and database checks in the restored VM through the guest agent, with the network links still down
- [x] #2 Database checks use local user login by default and an optional secret reference resolved at apply time; no secret value is stored, logged or shown
- [x] #3 Advisory checks can fail without failing the proof; each check retries until its window ends
- [x] #4 IP_DRILLS_FILE is schema-checked at startup with errors naming the docs section; docs give a copy-paste example per check kind and engine
- [x] #5 The Backups tab, plan preview and proof list show the new checks
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 067 (specs/067-drill-app-checks). Credentials answer by decision card (built on the recommendation: local user first, secret refs opt-in). Phase 1 back end (T001-T002) and phase 2 web/e2e (T003-T006), each dispatched to sonnet. ADR-0046.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator answer 2026-12-12 09:53Z (decision card): database checks log in as a local user first; secret references are opt-in. Phase 1 already built on this.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 judgment calls: secret passed via guest-agent input-data read into the env by a sh wrapper (the agent exec has no env field), argv stays a list; secret only on database checks (not sqlite); extra database key user; retrySec counts from the check start; exit 127 or not-found = client missing; startup refusal for exec-less adapters lives in drill wiring; GNU wget required for the fallback.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 2 (T003-T006): web, e2e 197/197, screens. Judgment calls: plan preview built in the UI from step params (packages/ui/src/lib/drill-checks.ts mirrors core describers); results as plain text with (advisory), no new tokens.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Drill database and app checks (spec 067, ADR-0046): restore drills now run declared command, http and database checks inside the restored VM through the guest agent, with the network links still down. Database engines are drivers (postgres, mysql/mariadb, sqlite); http uses curl or wget in the guest. Checks log in as a local user by default; a secret reference (env var filled from Vaultwarden) is opt-in and reaches the guest only through the exec input, never stored, logged or shown. Checks retry within a window; advisory checks can fail without failing the proof. IP_DRILLS_FILE is schema-checked at startup with errors naming the docs. The Backups tab, plan preview and proof list show the new checks.
<!-- SECTION:FINAL_SUMMARY:END -->
