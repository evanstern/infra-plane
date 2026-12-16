# Plan 151

- `packages/ui/src/components/ds/section-tabs.tsx` (new) and its test.
- `apps/web/app/routes/agents.tsx`: Needs you list (computed from the loader's runs and schedules),
  `SectionTabs`, hash and `?new=schedule` selection (extend `useSectionFocus`), one-line run rows,
  Agent keys link at the foot.
- `apps/web/app/components/runbooks/runbooks-section.tsx`: one-line rows, runnable-from-here in words.
- `apps/web/app/components/reports/reports-section.tsx`: one line of what the report found. Contract
  change only if the list lacks a summary field (`packages/contracts`, the core report list, the API).
- `apps/web/app/components/schedules/schedules-section.tsx`: only what a tab panel needs (heading
  inside the panel). Do not change `schedule-row.tsx` (TASK-182 owns it).
- Tests: `apps/web/test/*` for the agents page, runbooks and reports sections; `e2e/*.spec.ts` that
  visit `/agents`.
- Help: `docs/help/agents.md`, `docs/help/schedules-vs-agents.md` where they describe the layout.
