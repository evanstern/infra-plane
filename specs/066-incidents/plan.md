# Implementation Plan: Incidents and postmortem drafts

**Spec**: [spec.md](spec.md). Task TASK-70, spec 066, ADR-0045.

## Patterns to follow

- **Records with versions and audit, operator-only ops with preview and inverse:**
  `packages/core/src/app/hygiene/host-access.ts` and `operations/host-access.ts` (spec 064);
  the OPERATOR_ONLY_OPERATIONS list.
- **Alerts and groups:** `packages/core/src/app/alerts/` (`grouping.ts`, `service.ts`) and the
  `alert-group.ts` Inbox kind (secondary action like `hygiene-attention.ts`).
- **Inbox kind with evidence body:** `inbox/kinds/storage-will-fill.ts`, `research-open.ts`.
- **Timeline kinds and groups:** `packages/core/src/app/timeline*.ts` (`timeline-alerts.ts`,
  `timeline-deploys.ts`) and the TimelineRow in `packages/ui`.
- **LLM drafting with citations:** `packages/core/src/app/knowledge-draft.ts` (spec 072),
  `qa-prompts.ts`, the citation check (`qa-judge.ts`) and the [inferred] mark (spec 069).
- **Knowledge store:** `packages/core/src/ports/knowledge-store.ts` and its wiring (spec 072).
- **Jobs:** the scheduler job registry (spec 047) for the draft job.
- **Web:** a new route `apps/web/app/routes/incidents.$id.tsx`; plan links like
  `components/backups/drill-links.tsx`; the Incident family in `packages/ui/src/lib/states.ts`
  and the gallery; `node scripts/check-tokens.mjs`.
- **Goldens:** MCP goldens in `apps/server/test/fixtures` (`UPDATE_GOLDEN=1` twice, then biome).

## Rules

- Public repo: `example.internal` only; never write the production host name.
- No live model or Akashic calls in tests.
- Never hand-edit `backlog/`.
