# Implementation Plan: Knowledge capture

**Spec:** 072 · **Card:** TASK-53 · **ADR:** 0051

| Layer | Where | Change |
| ----- | ----- | ------ |
| Ports | `packages/core/src/ports/knowledge-store.ts`, `forge-change.ts` | D3, D4 |
| Domain | lesson and decision record schemas (ADR-0011 types), URNs | versioned, zod |
| Adapters | `packages/knowledge-akashic` (reuse the Akashic MCP client from `catalog-akashic`), `packages/knowledge-fake`; `packages/forge-github` gains the change side; `packages/forge-fake` gains it too | contract tests on fixtures |
| Core app | operations `knowledge.capture_lesson`, `knowledge.capture_decision`, `forge.open_runbook_change`, `inbox.open_research` in the registry (spec 037) with preview and inverse; drafting via the LLM port from the conversation | operator-only for agents |
| Inbox | item-kind registry entry `research.open` + evidence component | spec 034 pattern |
| Server | config `IP_KNOWLEDGE_STORE`, `IP_CHANGE_REPOS`; wiring; routes for drafting and capture | validated at startup |
| Web | Capture menu on a conversation; draft editor; diff confirmation (existing `diff` block); settled line; abstain action | Ask and panel |
| Docs | `docs/knowledge-capture.md`, deploy variables, ADR-0051 | |
| e2e | `e2e/capture.spec.ts` | three flows |
