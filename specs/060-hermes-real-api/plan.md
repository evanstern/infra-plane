# Implementation Plan: Hermes adapter against the real runs API

**Spec:** 060 · **Card:** TASK-107 · **Tier:** sonnet

- `packages/core/src/app/agent-runs/runs.ts`: `recordPlan(keyId, planId)` beside `recordRunbook`;
  the D2 guard in `readRuntime`.
- `packages/core/src/app/operations/plans.ts`: call `recordPlan` after `planChange` for agent actors.
  Follow how `investigation.ts` reaches the run service, and how it treats a missing service.
- `packages/agent-runtime-hermes/src/{fields,events,adapter}.ts`: D4 to D7.
- `packages/agent-runtime-hermes/test`: fixtures to the true shape, new cases.
- `docs/deploy.md`: in "Image channels", a short generic note on pull-timer deployments.

Gates: `pnpm check`, deny-list, MCP golden unchanged, biome on Markdown.
