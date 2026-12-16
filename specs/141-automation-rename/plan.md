# Plan 141

- `apps/web/app/lib/sections.ts`: label and description.
- `apps/web/app/routes/agents*.tsx` and pages under `/agents`: heading, `meta` title, breadcrumbs.
- Command bar entries (grep `"Agents"` / `Agents` in apps/web/app and packages/ui), assist profile labels
  (packages/core assist profiles, if they name the section), `docs/help/*.md`.
- Tests: update web unit tests and `e2e/*.spec.ts` that match the text "Agents" for the section.
