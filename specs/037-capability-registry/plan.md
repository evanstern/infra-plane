# Implementation Plan: Capability registry

**Spec**: [spec.md](spec.md) · **Task**: TASK-90 · **ADR**: 0022

## Summary

Move the 19 MCP tool definitions and the audit wrapper from `apps/mcp` into a registry of
`Operation`s in `packages/core`; make apps/mcp walk a resolved tool set. Pin behaviour with a
golden `tools/list` file and per-tool audit tests written first.

## Technical context

TypeScript, zod 4, Vitest, Turborepo. `apps/mcp` (`server.ts`, `tools/*.ts`, `env.ts`
`McpServices`), `packages/core/src/app/`, `packages/contracts`. Boundary check
`scripts/check-boundaries.mjs`. Server tests in `apps/server/test` (`surfaces.test.ts`,
`mcp-qa.test.ts`, `plans.test.ts`) exercise MCP over HTTP with fakes.

## Design

- `packages/core/src/app/operations/types.ts`: `Operation<I, O>`, `EffectClass`, `OperationHints`,
  `Requirement` (`{ port: "hypervisor" | "backups" | "llm" | ...; feature: string }` as a dotted
  path into that port's `capabilities()`), `OperationAudit` (`target`, `resultTarget`, `planId`),
  `OperationContext` (`services`, `actor`, optional `caller`).
- `operations/registry.ts`: `defineOperation`, `OperationRegistry` (ordered, ids unique, checked
  at construction), `createRegistry(ops)`.
- `operations/invoke.ts`: `invokeOperation(registry, id, rawInput, { actor, surface, caller })`
  moved from `registerAuditedTool`: parse input, `allowed` entry, run, outcome entry, created
  plan id link, `resultTarget`. Returns a discriminated result (`ok` with value, `refused` with
  code and detail, `failed` with code and reason) that the surface renders.
- `operations/tool-sets.ts`: `ToolSet` (`id`, `operations`), `DEFAULT_AGENT_TOOL_SET`,
  `resolveToolSet(registry, set, features)` where `features` reads each port's `capabilities()`.
- `operations/<domain>.ts`: one file per current `apps/mcp/src/tools/*.ts`, plus `whoami`.
- `McpServices` moves to core as `OperationServices` (apps/mcp re-exports its name).
- Agent key: `AgentKeyRecord.toolSet?: string | null`, surfaced on `AgentKeyView` and on the
  verified caller; `createMcpHandler` resolves the key's set per request.
- apps/mcp `server.ts`: `registerOperation(host, op)` maps hints to annotations and the
  `invokeOperation` result to `CallToolResult` exactly as today.

## Constitution check

ADR-0005 (ports), ADR-0009 (gate unchanged: `apply_change` still runs the gate), ADR-0012/0020
(core imports no MCP SDK), ADR-0021 (schemas in contracts), ADR-0022.

## Phases

1. Golden tests on current code (tools/list golden, per-tool audit and error tests).
2. Core types, registry, invoke, and moving every tool; apps/mcp walks the registry.
3. Tool sets, `requires` filtering, agent key tool set.

## Gates

`pnpm check`; boundary check; golden diff empty; CI check, e2e, gitleaks, deny-list.
