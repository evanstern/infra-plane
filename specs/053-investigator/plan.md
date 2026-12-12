# Implementation Plan: Investigator agent

**Spec:** 053 · **Card:** TASK-56

## Summary

An investigator tool set enforced by the runtime's key, runs with a kind and a subject, three
new agent tools (hypotheses, runbook search, document read), an untrusted-content envelope,
Investigate on alert inbox items and a confirmed chat operation, and run-page sections.

## Technical context

Builds on spec 052 (agent runs), 037 (registry, tool sets), 040 (record confirmations in chat),
the inbox item-kind registry and the context-source port.

## Design

- Contracts: run `kind`, `subject`, hypothesis schema, runbook ref, untrusted envelope,
  runtime `role`.
- Core: `operations/investigation.ts` (`report_hypothesis`, `find_runbook`, `get_document`,
  `start_investigation`), the `agent.investigator` tool set, untrusted wrapping in the listed
  read operations (agent and chat surfaces both), run service `startInvestigation` with the
  task template and one-open-per-subject, runtime role on add.
- MCP: investigator golden file; default golden unchanged.
- Fake runtime: an `investigate` script that reports hypotheses, calls `find_runbook`, meets an
  injected log line and ignores it, and proposes a plan.
- Web: Investigate on alert inbox items, role choice in Settings, run page Hypotheses and
  Runbook loaded, kind on the Agents page, chat confirmation for `start_investigation`.

## Phases

1. Contracts, core, MCP, fake script, API (US1-US4 core).
2. Web and UI, chat start (US5), e2e, screens.

## Gates

`pnpm check` (baseline store-postgres only), deny-list, both golden files, token check, no
live runtime run.

## Phase 1 decisions

- **start_investigation representation (Q1 open).** ADR-0022's four effect classes stay closed.
  The operation is `effect: "record"` with a new optional `mark: "run"` on the Operation type.
  `record` is what makes chat hold the call for confirmation with a preview (spec 040); `mark`
  is what the confirmation and the tool row show as "starts a run" (the UI `EffectMark` already
  has `run`). It is in `OPERATOR_ONLY_OPERATIONS` and in no tool set. If Q1 resolves to a fifth
  effect class, only this one field changes.
- **report_hypothesis is a `record` operation** the investigator's key performs on its own open
  run. It is in `INVESTIGATOR_ONLY_OPERATIONS`, not in the default set or any chat set.
- **Envelope.** `{ untrusted: true, source, content }` wraps the whole former result as
  `content`. tools/list carries input schemas only, so no golden changes. The `get_task_log`
  display projector unwraps it.
- **Runbook match.** A document is a runbook when `IP_RUNBOOK_MATCH` (default `runbook`,
  case-insensitive) is in its title, locator or id. Only `document` sources are searched. A
  document id is `<source>:<item id>`.
- **Runbook loaded.** `get_document` of a runbook is noted on the caller runtime's only open
  investigation (none or several: not noted), bounded at 10.
- **Subject.** An inbox item id (known kind prefix) resolves to its title and evidence ids
  (`<item id>#<n>`); anything else is an entity reference passed as context.
- **Demo.** `IP_AGENT_RUNTIME=fake` also configures `demo-investigator`; the scripted agent's tool
  calls run through the operation registry as that runtime's own key.
