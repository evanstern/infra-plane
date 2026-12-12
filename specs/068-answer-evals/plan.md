# Implementation Plan: Answer-quality evals

**Spec:** 068 · **Card:** TASK-52

## Summary

Golden-set schema and a demo set, a core eval runner that asks through the real Qa service and
scores five metrics, a CI script with thresholds, `eval-run` records with a Settings page and
trend, and a more tolerant judge parse.

## ADR impact

ADR-0010 is unchanged: the judge's verdicts and reasons are as specified; only its prompt and
parser tolerance change.

## Design

- Contracts: golden set and case schemas, thresholds, eval-run record and views.
- Core: `app/evals/{golden,score,runner,service}.ts`; Qa tag for eval turns excluded from
  history; judge prompt and parser in `qa-judge.ts`.
- CI: `apps/server/src/eval-demo{,-cli}.ts`, run by `pnpm eval:demo` (a turbo task) inside `pnpm check`.
- API: `GET /api/evals/sets`, `POST /api/evals/runs`, `GET /api/evals/runs`, `GET
  /api/evals/runs/:id`; audit `eval.*`; operator-only.
- Web: Settings > Answer quality (sets, start a run, runs with metrics, trend, case table linking
  answers).

## Phases

1. Contracts, scoring, runner, judge parse, demo set and CI script.
2. Records, API, web, e2e, screens.

## Gates

`pnpm check` (includes `eval:demo`; baseline store-postgres only), deny-list, MCP golden files
unchanged, token check.
