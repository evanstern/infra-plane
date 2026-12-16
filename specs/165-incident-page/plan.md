# Implementation Plan: The incident page

**Spec:** 165 · **Card:** TASK-194 · **Needs:** TASK-177 (phase 2 plan block)

| Layer    | Where                                                                                        | Change                                                                                     |
| -------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Helpers  | `apps/web/app/lib/incidents.ts`                                                              | `incidentBrief(view, plans)`, `whatHappened(events, notes)` (merge, order, de-duplicate)   |
| Page     | `apps/web/app/components/incidents/incident-view.tsx` (split into `incident-brief.tsx`, `incident-tabs.tsx` as it grows) | brief, waiting plan block, `SectionTabs`, notes in What happened, Members dialog |
| Plan     | the phase 2 plan block from `packages/ui` (`ds/plan-block.tsx` as TASK-177 leaves it) and the client the chat uses to read and act on a plan | reused, not forked                                                                         |
| Docs     | `docs/help/incident-page.md`, `resolve-an-incident.md`, `declare-an-incident.md`; SPEC.md incident section if it lists sections | tabs and the brief                                                                         |
| Tests    | `apps/web/test/incident*.test.tsx`, `e2e/incidents*.spec.ts`                                  | SC1 to SC6                                                                                  |

Interpretations: the brief's "Now" fact is the newest evidence row, since the view has no separate
reading; the waiting plan is read on page load only (the plan block refreshes itself as in chat).
