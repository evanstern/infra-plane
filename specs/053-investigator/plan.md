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
