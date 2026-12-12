# Tasks: More agent runtimes (spec 079, TASK-55)

**Input**: [spec.md](spec.md), [plan.md](plan.md), ADR-0072. Commit as `TASK-55 T0xx: <summary>`.
Tests first. No push. No real Paperclip or OpenClaw is contacted.

## Phase 1: Decision and plan

- [x] T001 spec.md, plan.md, tasks.md, deviations.md, ADR-0072 and its index row

## Phase 2: Adapters

- [x] T002 `AGENT_RUNTIME_KINDS` gains `paperclip` and `openclaw`; `check` on the runtime service; tests
- [x] T003 `packages/agent-runtime-paperclip`: fields.ts, adapter, fixture server, unit and contract tests; boundary rules, tsconfig references
- [x] T004 `packages/agent-runtime-openclaw`: fields.ts, adapter, WebSocket fixture, unit and contract tests; boundary rules, tsconfig references

## Phase 3: Server, web, e2e

- [x] T005 Config (`IP_AGENT_RUNTIME`, `IP_PAPERCLIP_*`, `IP_OPENCLAW_*`), wiring, start-up record, fixture port; check and capabilities API; server tests
- [x] T006 Settings → Agent runtimes (capabilities, Check); run page (runtime, Paperclip issue URL); web tests
- [x] T007 `e2e/paperclip.spec.ts` and `deploy/compose.paperclip.yaml`; fake-runtime e2e unchanged

## Phase 4: Docs and close

- [x] T008 `docs/agent-runtimes.md` sections, `docs/deploy.md` rows, README env lines
- [x] T009 Hard-coded counts and goldens, `pnpm check --continue`, full e2e on the native demo stack, screenshots, denylist
- [x] T010 Board: criteria, plan, notes, final summary
