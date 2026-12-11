# Feature Specification: Capability registry, with the MCP server generated from it

**Feature Branch**: `claude/project-thread-k8jklu` (TASK-90, wave 1 product build sweep, lane B)

**Created**: 2026-12-11

**Status**: Draft

**Input**: Backlog TASK-90. "Every existing tool is defined once in the core; apps/mcp registers
tools by walking the registry. No behaviour change. Scope: registry and definition type in the
core; schemas in packages/contracts; the audit wrapper moves from apps/mcp to the registry; tool
sets as data; an agent key can carry a tool set." Architecture: ADR-0022 (accepted 2026-12-11).

## Context

`apps/mcp` registers 19 tools by hand (`whoami` and 18 domain tools: `list_nodes`, `list_vms`,
`get_vm`, `list_snapshots`, `plan_change`, `get_plan`, `list_plans`, `apply_change`,
`get_task_log`, `list_backups`, `get_backup_subject`, `query_audit`, `verify_audit`,
`ask_question`, `get_answer`, `get_answer_freshness`, `list_conversations`,
`get_conversation`). Each registration carries its description, input schema, MCP annotations,
audit target and handler, and runs through `registerAuditedTool`, which writes the `allowed`
entry and one outcome entry. The chat cannot use any of it, and the next cards (TASK-91 chat
tool loop, TASK-94 profiles) need one definition that every surface can project.

ADR-0022 decides: one registry of `Operation`s in `packages/core`; fields `id`, `input`,
`output`, `effect`, `requires`, `display`, `evidence`, `audit`, `run(ctx, input)`; MCP tools
generated from it; an operation whose `requires` is not met is absent from every tool set; MCP
served by walking the registry with today's audit wrapper; an agent key carries a tool set, the
same object a view profile uses.

## User stories

### US1: An agent sees exactly the tools it sees today (P1)

An agent connected over MCP lists and calls tools and gets the same names, input schemas,
annotations, outputs, errors and audit entries as before.

**Acceptance**:

1. Given the server before and after this change, when an agent calls `tools/list`, then the
   tool names, descriptions, titles, input JSON schemas and annotations are identical (golden
   file written before the refactor).
2. Given each tool, when it is called with valid input, then its structured content and text are
   unchanged, and the audit log holds the same `allowed` and outcome entries (surface, tool,
   target, planId, outcome, reason).
3. Given an unauthenticated call, a `ToolRefusal`, a `PortError` and an unexpected throw, then
   the error results and audit entries are unchanged.

### US2: Each operation is defined once in the core (P1)

**Acceptance**:

1. Every one of the 19 tools is an `Operation` in `packages/core`; `apps/mcp` holds no tool
   handler and registers tools only by walking the registry.
2. The audit wrapper (intent entry before the handler; outcome entry after; refusal and failure
   mapping) lives in the core as `invokeOperation`, so a later surface (chat) gets the same
   audit by construction. The MCP surface passes `surface: "mcp"`.
3. Input schemas that are wire contracts live in `packages/contracts` (ADR-0021); a tool whose
   schema is not shared keeps it beside its operation.
4. The boundary check passes: the core imports no MCP or AI SDK package.

### US3: Tool sets are data, filtered by what the adapters can do (P2)

**Acceptance**:

1. A tool set is data: an id and a list of operation ids. The default agent set holds all 19.
2. Resolving a tool set drops every operation whose `requires` names a port feature the
   configured adapter reports as false (for example an operation requiring
   `hypervisor.backups.list` when the hypervisor adapter reports it false). Such an operation is
   absent from `tools/list` and cannot be called.
3. An agent key record may carry a tool-set id. A key without one gets the default set; a key
   with an unknown id gets an empty set and a startup or verify-time warning in the log, never
   the full set.
4. No UI is added; the Agent keys page shows tool sets in a later card.

## Requirements

- **FR-001** `Operation` type and registry in `packages/core` (`app/operations/`), with the
  ADR-0022 fields. `effect` is one of `read`, `ui`, `record`, `change`; this task sets `read` for
  reads and `change` for `plan_change` and `apply_change`; `whoami` is `read`.
- **FR-002** `display` and `evidence` are optional and left unset in this task (TASK-91, TASK-92
  fill them).
- **FR-003** MCP-only presentation (annotations, title) is carried as surface-neutral `hints`
  (`readOnly`, `destructive`, `idempotent`, `openWorld`) that apps/mcp maps to MCP annotations
  without changing any value.
- **FR-004** `run(ctx, input)` receives the services and the actor (and, for `whoami`, the
  caller's key id and name); never a surface object.
- **FR-005** `OperationRefusal` in core replaces `ToolRefusal` semantics; apps/mcp keeps the
  `ToolRefusal` name as an alias if anything outside apps/mcp imports it.
- **FR-006** apps/mcp walks the resolved tool set, registers each operation with the MCP SDK, and
  converts results and errors exactly as today.
- **FR-007** Tests first: the golden `tools/list` file and an audit-entry test for every tool are
  written and pass against the current code before any tool moves.
- **FR-008** No site data (ADR-0002); fixtures use placeholders.

## Success criteria

- **SC-001** Golden `tools/list` and per-tool output and audit tests pass unchanged after the
  move.
- **SC-002** `pnpm check` green (store-postgres only in CI), e2e green in CI.
- **SC-003** A test proves an operation with an unmet `requires` is absent from `tools/list`.

## Out of scope

Chat tool calling (TASK-91), display blocks (TASK-92), profiles (TASK-94), UI for tool sets,
pass-through MCP (TASK-102), new tools.
