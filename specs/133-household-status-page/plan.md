# Implementation Plan: Household status page

**Spec:** 133 · **Card:** TASK-84 · **ADR:** 0126

| Layer | Where | Change |
| ----- | ----- | ------ |
| Contracts | `packages/contracts/src/household-status.ts`, `authorization.ts`, `catalog.ts`, `errors.ts`, `app-pages.ts` | view, note, household block, `household` role, `householdOnly` on `/authz/me`, `household.note_invalid`, `/status` page |
| Authorization | `packages/core/src/app/authz/*`, `ports/authorization.ts`, `packages/authz-cedar` | role `household`, resource `household-status`, `canViewHousehold`, `householdOnly`, `mayList` ignores the role; Cedar template `role-household` |
| Records | `ports/record-store.ts`, `startup-checks.ts`, `apps/server/src/record-types.ts` | `status-note` |
| Core | `packages/core/src/app/household/` | status note service; household status service and the state mapping |
| Operations | `operations/household.ts`, `tool-sets.ts` | `set_status_note`, `clear_status_note`, operator only |
| Catalog | `ports/service-catalog.ts`, `catalog-record.ts` | `household` block carried through every adapter |
| API | `apps/api/src/api/household.ts`, `catalog.ts`, `auth/authorize.ts` | `GET /api/household/status`; note routes; the household path in the authorization middleware |
| Server | `apps/server/src/app.ts`, `env.ts`, `household-wiring.ts`, `index.ts` | build both services in `createApp` (prod and demo share it); demo note |
| Demo | `catalog-file/src/demo.ts`, `identity-fake`, `deploy/demo/authz-bindings.json` | three marked services, one household person and binding |
| Web | `routes/status.tsx`, `components/household/*`, `lib/household.ts`, `root.tsx`, service page and form, user menu | minimal shell, the page, the note control, the redirect |
| Docs | `docs/household-status.md`, `docs/authorization.md`, `docs/service-catalog.md`, ADR-0126 | role, setup, mapping, what is never shown |
| Tests | contracts, core, authz-cedar, api and server harness, web, `e2e/household-status.spec.ts` | SC1 to SC8 |

Interpretations: the role is outside the owner, operator, viewer ladder; the view is parsed
through its strict schema as the last step; an incident whose title is unreadable is dropped, not
the page; the redirect runs on the server, in the root loader, before any route loader reads data the
person may not see (no client-side flash of an error page).
