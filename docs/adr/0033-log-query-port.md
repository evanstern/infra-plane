---

number: 0033
title: Log-query port, runtime-neutral, read-only, with Loki as the first adapter
date: 2026-12-12
status: Accepted
tags: [architecture, ports, logs, loki, victorialogs]
---

# ADR-0033: Log-query port, runtime-neutral, read-only, with Loki as the first adapter

## Context

The workload runtime (ADR-0026) serves one container's recent lines on demand. It cannot search
across hosts, across restarts or across a week. The operator wants logs from every container and
host searchable in one place, with the store's own retention, plus a question-to-query box and a
view of what is new since yesterday (spec 061, TASK-67).

ADR-0005 requires a port for every external system and ADR-0026 recorded the rule that the product
never assumes one tool. ADR-0007 reads live sources in place; ADR-0002 keeps site data out of the
repository. Two questions were left open and are decided by default until the operator answers:
which store first (Q-A, since answered: Loki) and whether infra-plane deploys the store (Q-B).

## Decision

1. **One read port.** A `LogQueryPort` answers `query`, `countOverTime`, `compile` and, when the
   adapter declares it, `queryNative`, plus a `capabilities()` record (`nativeQuery`, `language`,
   `retentionDays`, `labels`).
2. **The port speaks labels, not entities.** A neutral `LogQuery` carries label selectors, text
   terms, excluded terms, a level, a window and a limit. The core maps entity keys to selectors
   through the label mapping from deployment configuration (`IP_LOGS_FILE`); selectors are grouped
   (an OR of AND-groups: labels inside a group must all match, any one group may match), so an
   entity can map to "host and container" as one group. No adapter knows what a stack or a VM is.
3. **Each adapter compiles the neutral query to its own language.** The compiled text is shown
   read-only beside the editable neutral fields. Where `nativeQuery` is declared, the operator may
   run a native query directly; it is operator-only and audited with its text.
4. **Read-only (Q-B).** infra-plane never writes to a store and never deploys one or its
   collector; both are the operator's, in their deployment repository. Adapters throw only
   `PortError` (`Unreachable`, `Forbidden`, `Invalid` with the store's message redacted,
   `Unsupported`); a credential never appears in a message.
5. **Retention is the store's.** infra-plane stores no log lines (ADR-0007). It shows the
   retention the adapter can read or the configuration states, else none.
6. **Loki is the first adapter** (Q-A, the operator's pick, 2026-12-12; `logs-loki`, LogQL),
   tested against a local fixture server. VictoriaLogs (`logs-victoria`, LogsQL) is a second
   adapter, built to the same contract suite. A fake (`logs-fake`) serves tests and the demo.
   Another store is a new adapter package plus the composition root, with no core change.
7. **Redaction, cut and untrusted marking are core work.** Every line is redacted and cut at 4 KB
   with the same code as runtime logs, whatever the adapter returns; lines are cited as live state
   and are untrusted data.
8. **Natural language drafts, never runs.** The LLM port turns a question into a draft query; the
   draft never calls the store, and nothing runs until the operator presses Run.

## Consequences

- Adding another store is a new adapter package passing the shared contract suite.
- Adapters depend on vendor endpoints and field names the repository cannot verify offline; each
  assumption is recorded in the feature's deviations and checked against a live store before
  release.
- Tests never contact a real store.
- A native query is harder to bound than a neutral one, so `query_logs_native` stays out of the
  default agent tool set.

## References

- ADR-0005 (ports and adapters), ADR-0007 (live sources), ADR-0026 (workload runtime,
  runtime-neutral rule), ADR-0002 (no site data), ADR-0006 (LLM port), ADR-0021 (contracts and
  error codes), ADR-0022 (capability registry), ADR-0027 (health ports, the pattern followed).
- `specs/061-log-store/spec.md`, `research.md` R1 to R7.
