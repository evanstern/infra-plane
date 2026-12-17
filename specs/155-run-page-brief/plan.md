# Plan 155

- `apps/web/app/routes/agents.runs.$id.tsx`: brief, plan section, tabs; split components into
  `apps/web/app/components/agents/` (`run-brief.tsx`, `run-tool-calls.tsx`, `run-about.tsx`).
- Plan block: `packages/ui/src/components/ds/plan-block.tsx` (TASK-177) with the approve/run handlers the chat
  uses (find them in apps/web's chat plan block wiring) so the same API calls are made.
- Tool call row: `packages/ui/src/components/ds/run-tool-row.tsx` or a run-page row; JSON via `formatJson`.
- No contract change expected; derive the sentence and facts from the run view. If a needed field is missing,
  derive from what exists and note it; do not change the agent runtime port.
- Tests: `apps/web/test/*run*`, `investigator` tests, e2e `agents`, `investigator`, `paperclip`, `runtime`.
