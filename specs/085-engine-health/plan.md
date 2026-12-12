# Plan: Engine health (spec 085, TASK-139, card CE-4)

## Approach

Everything derives from the `engine-call` ring (spec 082): no new record type, nothing stored.

| Area      | Files |
| --------- | ----- |
| Contracts | `contracts/src/engines.ts` (`engineUnreachableSchema`, `engineHealthSchema`, detail `unreachable`), `timeline.ts` (four `engine.*` kinds, `engine:` entity keys) |
| Core      | `app/engines/health.ts` (`streakOf`, `buildHealth`, `engineTransitions`); `service.ts` (`health`, `unreachable`, `stateChanges`, detail `unreachable`); `inbox/kinds/engine-unreachable.ts`; `timeline-engines.ts`; `timeline-audit.ts` (maps `engine:` targets) |
| Server    | `config.ts` (D1 env vars, `engineLimits`), `engines-wiring.ts`, `app.ts`/`index.ts`/`reports-wiring.ts` wiring |
| API       | `GET /api/engines/:engine/health`, audited `engines.health` |
| Web       | Health and Changes tabs and routes, `unreachable-banner.tsx`, capabilities unknown, flag on Overview tab, `engine-unreachable-body.tsx`, timeline row icons and entity link |
| Docs      | `docs/deploy.md` settings rows, `docs/mcp-sources.md` |

## Verification

Core tests with a scripted stub source (streak, one item, closes itself, evidence has no URL or
token, strip classes, counts-from, transitions); config, API and web tests; e2e in
`e2e/engines.spec.ts`; `turbo run lint lint:root boundaries tokens build typecheck test eval:demo`.
