# Implementation Plan: Settings rows

**Spec:** 164 · **Card:** TASK-193 · **Builds on:** spec 163 (TASK-192)

| Layer    | Where                                                                                    | Change                                                         |
| -------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Shared   | `apps/web/app/components/settings/settings-row.tsx` (new)                                | the one-line row: name, state, mark, actions (D1)              |
| Host     | `components/settings/host-access-section.tsx`, `host-access-form.tsx`, `lib/host-access.ts` | row sentence and mark, Edit holds address/accounts/Disable/Reset, Test all (D2) |
| Sections | the section files named in spec 164 D3                                                    | rows cut per the table; Remove/Revoke/Reset into Edit or Details |
| Docs     | `docs/help/*.md` that name a moved action                                                  | "in Edit"                                                      |
| Tests    | web tests beside each section; `e2e/*.spec.ts` that touch a moved field                    | SC1 to SC4                                                     |

Interpretations: Test all runs tests one at a time (the host adapter opens SSH sessions; no burst).
A "Details" dialog reuses the section's existing dialog component read-only where one exists;
otherwise it is a `Dialog` with a definition list of the moved fields.
