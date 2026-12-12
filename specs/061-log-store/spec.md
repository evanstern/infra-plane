# Feature Specification: Central log store and log queries

**Feature Branch**: `claude/project-thread-7hqide` (wave-2 runbook, lane D; wave-1 OC-1)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-67. "Logs from all containers and hosts are searchable in one place with
retention. Natural-language questions become a query the operator can see and edit before it runs.
Scope: central log store with retention (E2); log patterns and 'what is new since yesterday' (E3);
natural-language log and metric queries, shown and editable (E4). New ports or adapters: a
log-store port and a first adapter (for example VictoriaLogs or Loki). Open questions: which store
and collector; whether infra-plane deploys the store or only reads one."

## Context

Sources, in order of authority: the operator's runtime-neutral rule (never assume one tool or
vendor; every integration is a port with pluggable adapters); the decision record; accepted ADRs
(ADR-0005, ADR-0006, ADR-0007, ADR-0010, ADR-0022, ADR-0024, ADR-0026); `docs/design/product/
SPEC.md` §7.2 (Logs tab), §7.3 (Logs report), §11.6, §11.11 (log block, "Open full size"), §11.15
(log lines are untrusted data); the wave-2 runbook (W2-OC-1, W2-OC-2).

**Open questions, asked once by decision card when this spec was written:**

- **Q-A. First log-store adapter.** Answered by the operator 2026-12-12: **Loki** (LogQL). The
  VictoriaLogs adapter, built before the answer, stays as a second adapter; the fake ships either
  way.
- **Q-B. Deploy or read.** Answered by the operator 2026-12-12: **only read**. infra-plane reads a
  store the operator deploys, with its collector, in their deployment repository. The
  collector is then a deployment concern: this card documents one sample collector setup and
  assumes nothing about which one runs.

**Settled here from evidence:**

- **Retention is the store's.** infra-plane reads in place (ADR-0007) and stores no log lines. It
  shows the store's retention where the adapter can read it.
- **One neutral query.** Surfaces build a `LogQuery` (entity selectors, text terms, level, time
  window, limit); each adapter compiles it to its own language. The compiled native query is
  shown read-only beside the editable neutral fields, and an "Edit as <language>" mode lets the
  operator run a native query directly when the adapter declares `nativeQuery`.
- **Natural language makes a draft, never a run.** The LLM port (ADR-0006) turns a question into a
  `LogQuery` draft; the page shows it filled in; nothing runs until the operator presses Run
  (E4: shown and editable). Through the assistant, `query_logs` is a read capability; a question
  in the panel runs the drafted query and the log block shows the query it ran.
- **Patterns in core.** "What is new since yesterday" compares pattern counts between two windows
  using core-side templating (numbers, hex, UUIDs, IPs, quoted strings masked), so every adapter
  gets the same answer.
- **Built logs stay.** The Logs tab on stacks and services (TASK-45) reads the runtime on demand.
  With a store configured, the tab reads the store (history, search across restarts) and keeps
  "Live from the runtime" as a toggle; without one, it is unchanged.
- **Metric questions.** E4 names metric queries too. This card drafts metric questions only to
  the metrics already read (TASK-66: host CPU, memory, disk); a metric-store port is not added.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Logs report (Priority: P1)

`/estate/reports/logs` queries across the estate: entity picker (node, VM, stack, service,
workload), text terms, level, time window. Results stream in the built LogStream with time, entity,
level and line; a count-over-time chart sits above.

**Acceptance Scenarios**:

1. **Given** the fake store with lines from three stacks, **When** the operator filters to one
   stack and the term "error", **Then** only matching lines from that stack show, newest first,
   with the count chart for the window.
2. **Given** a log block in the assistant, **When** "Open full size" is pressed, **Then** the
   report opens with the same query.
3. **Given** the store is unreachable, **Then** the report says so by name and shows no stale
   lines as current.
4. Every line is redacted (the built `redactSecrets`) and cut at 4 KB before it is served.

---

### User Story 2 - Logs tab from the store (Priority: P1)

Entity Logs tabs (node, VM, stack, service) read the store filtered to the entity, with search and
follow (poll every 5 s). Stacks and services keep "Live from the runtime".

**Acceptance Scenarios**:

1. **Given** a VM page, **Then** its Logs tab shows lines from the VM and everything placed on it.
2. **Given** no store configured, **Then** VM and node pages have no Logs tab and stack and service
   tabs read the runtime as built.

---

### User Story 3 - What is new since yesterday (Priority: P2)

A "New since yesterday" view lists patterns seen in the last 24 h that did not occur in the 24 h
before, and patterns whose count rose by 10× or more, each with a count, first seen, an example
line and a link that queries it.

**Acceptance Scenarios**:

1. **Given** a pattern `connection refused to <ip>:<n>` appearing only today, **Then** it is listed
   as new with its count and example.
2. **Given** a pattern at 5 yesterday and 80 today, **Then** it is listed as rising (×16).
3. **Given** more than the scan limit of lines (default 20,000 per window), **Then** the view says
   it sampled and how many.

---

### User Story 4 - Natural-language queries, shown and editable (Priority: P1)

The operator types a question ("errors from the photos stack since 2 am"). The page fills the query
fields and shows the native query. The operator edits and presses Run.

**Acceptance Scenarios**:

1. **Given** a question, **When** drafted, **Then** the fields show entity `service:photos`, term
   `error`, window from 02:00 local, and nothing has run (no store request made).
2. **Given** the LLM is unavailable, **Then** the question box says so and the fields stay
   editable by hand.
3. **Given** a drafted query naming an entity infra-plane cannot place, **Then** that field is
   flagged and Run is disabled until it is fixed.

---

### User Story 5 - Agents, assistant and Timeline (Priority: P2)

Read operations `query_logs`, `log_patterns` and `draft_log_query` serve agents and the assistant
(the log display block and the count-over-time chart read from them). Log lines are cited as live
state with their read time and are untrusted data (SPEC §11.15). Settings lists the log store
(adapter, retention, last read).

### Edge Cases

- Lines without an entity label: shown under "Unplaced" with the labels they have.
- A query window larger than the store's retention: the page says what retention allows.
- A very chatty query: limited (default 500 lines in the UI, 5,000 through the API), with "more
  lines exist" shown.
- A native query that the adapter refuses: the store's error message, redacted, in the query box.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The core MUST define a **log-query port**: `query(LogQuery, deadline)` → lines,
  `countOverTime(LogQuery, step, deadline)` → buckets, `compile(LogQuery)` → native text,
  `queryNative(text, window, limit, deadline)` when `capabilities().nativeQuery`, and
  `capabilities()` (`nativeQuery`, `language`, `retention`, `labels`). Shared contract suite.
- **FR-002**: Adapters: `logs-fake` (with control and demo lines on the demo entities) and the
  operator's first pick, `logs-loki` (Q-A), and `logs-victoria`, each against a fixture server.
- **FR-003**: The store, its label mapping to entities (for example `host`, `container`,
  `compose_project` → entity keys, with overrides) and limits come from `IP_LOGS_FILE` (or
  `IP_LOGS=fake`). Credentials come from env variables the file names. No site value committed.
- **FR-004**: A **log service** in core MUST place lines on entities, redact and cut lines, run
  queries with limits and deadlines, compute patterns and "new since yesterday", and draft queries
  from questions through the LLM port with a schema-validated output.
- **FR-005**: HTTP routes and read operations MUST serve query, native query, count over time,
  patterns, new-since and draft, audited as reads; a native query is audited with its text.
- **FR-006**: The web product MUST serve the Logs report, store-backed Logs tabs (node and VM gain a
  Logs tab when a store exists), the New since yesterday view, and the question-to-query box.
- **FR-007**: Log lines are a live context source for cited Q&A and are marked untrusted.
- **FR-008**: infra-plane MUST NOT write to the store or deploy anything (Q-B).

### Key Entities

- **LogQuery**: entities (keys), terms (all must match), exclude terms, level (`error`, `warn`,
  `info`, `debug`, any), from, to, limit.
- **LogLine**: at, entity key or null, labels, level or null, text (redacted, cut).
- **Pattern**: template, count, first seen, example, change (`new`, `rising` with factor).
- **QueryDraft**: question, query, unplaced fields, the LLM's one-line reading of the question.

## Success Criteria _(mandatory)_

- **SC-001**: A query over 24 h of the demo's lines answers within 2 seconds.
- **SC-002**: Ten sample questions in the test suite draft the expected fields with the fake LLM;
  none of them causes a store request before Run.
- **SC-003**: Adding another store (Elasticsearch, OpenObserve) changes no file outside a new adapter package and the composition root.

## Assumptions

- The operator deploys the store and collector; reaching the store from the server is deployment
  configuration. No live test touches a real store without the operator's go-ahead.
- Traces are TASK-83. Alert rules on log patterns are a later detector kind (TASK-68's registry).
