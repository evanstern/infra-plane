# Implementation Plan: Central log store and log queries

**Branch**: `claude/project-thread-7hqide` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

A log-query port (ADR-0033) with a fake, a Loki adapter (the operator's pick) and a VictoriaLogs adapter; a core log
service that maps entities to label selectors, redacts and cuts lines, runs queries, counts over
time, finds patterns new since yesterday, and drafts queries from questions through the LLM port
without running them; reads and operations; the Logs report, store-backed Logs tabs, the New since
yesterday view and the question-to-query box; a live Q&A source. Read-only (Q-B). Decisions:
[research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node. **Dependencies**: none new. **Storage**: none (reads in
place). **Testing**: vitest, contract suite, fixture server, fake LLM; e2e in CI.
**Performance**: 24 h query within 2 s on the demo. **Constraints**: no store writes; redaction;
no site data; credentials from env. **Scale**: queries capped at 5,000 lines.

## Constitution Check

- [x] I. No site data: store and label mapping in a deployment file.
- [x] II. Ports and adapters: one port, contract suite, fake; several adapters.
- [x] III. Gate writes: none.
- [x] IV. Cite or abstain: log lines cited as live state, untrusted.
- [x] V. Vertical slice: port, adapters, core, API, operations, Q&A, web, e2e.

## Project Structure

```text
docs/adr/0033-log-query-port.md
docs/logs.md
packages/contracts/src/logs.ts
packages/core/src/ports/log-query.ts
packages/core/src/app/logs/{service,mapping,patterns,draft}.ts
packages/core/src/app/operations/logs.ts
packages/core/test/contract/log-query.contract.ts
packages/logs-fake/  packages/logs-loki/  packages/logs-victoria/  packages/source-logs/
apps/server/src/logs-wiring.ts, config.ts
apps/api/src/api/logs.ts
apps/web/... (Logs report, Logs tabs on node/VM and store mode on stack/service, New since yesterday, question box, Settings row)
e2e/logs.spec.ts
```

## Phases

1. ADR-0033, contracts, port, contract suite; logs-fake; logs-victoria (fixture server).
2. Core: mapping, service (query, count, redaction), patterns, draft, operations, source-logs.
3. Server, API, web, e2e, docs.
