# Implementation Plan: Settings in five tabs

**Spec:** 163 · **Card:** TASK-192 (closes TASK-184)

| Layer    | Where                                                                                       | Change                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Registry | `apps/web/app/lib/settings-sections.ts` (new)                                               | tabs, sections, ids, old-anchor map, `resolveSettingsLocation(search, hash, attention)`                |
| Shell    | `apps/web/app/components/settings/settings-shell.tsx` (new)                                 | tabs, panels, the sentence, `SettingsSection` row, status context `useSettingsSectionStatus()`         |
| Route    | `apps/web/app/routes/settings.tsx`                                                          | owner view in the shell; non-owner view as today (D8)                                                  |
| Sections | `components/settings/*-section.tsx`, `agents/agent-runtimes.tsx`, `logs/logs-settings.tsx`, `storage/storage-settings.tsx` | drop card frame and `<h2>`; report state and attention (D3)                                            |
| Agent keys | `components/settings/agent-keys-section.tsx` (new), `routes/agent-keys.tsx`, `routes/agents.tsx`, `lib/user-menu.ts` | move the body; redirect; drop the head link and menu entry (D7)                                        |
| Docs     | `docs/help/settings.md`, help notes naming Settings sections, `docs/design/product/SPEC.md` Settings section if it lists the cards | tabs, where each section is                                                                            |
| Tests    | `apps/web` unit and render tests beside the files; `e2e/*.spec.ts` that visit `/settings` or `/agent-keys` | SC1 to SC7                                                                                             |

Interpretations: the panels and section bodies stay mounted so states are known without opening
anything (the page already loads every section's data today, so the cost does not change). The
sentence names sections, not their states, to stay one line. A section that renders nothing today
when it has no data (Storage) reports "Nothing found yet." and stays in the list.
