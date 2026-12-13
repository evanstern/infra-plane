---

number: 0111
title: Audit spans are a projection of the audit log, exported as OpenTelemetry GenAI spans
date: 2026-12-13
status: Accepted
tags: [audit, observability, opentelemetry, approvals]
---

# ADR-0111: Audit spans are a projection of the audit log, exported as OpenTelemetry GenAI spans

## Context

The audit log is the record of truth for every call infra-plane makes (ADR-0009, ADR-0085): a
hash chain of rows, each with an actor, a tool, a target, an outcome and, for the chat assistant,
the conversation and the turn. Operators who already run a tracing backend want to see assistant
turns and plan lifecycles there beside their other traces (feature map I3). The OpenTelemetry
GenAI semantic conventions name the spans and attributes an agent run should carry.

Two questions went to the operator as decision cards on 2026-12-13 (W5-OC-1). The answers used
here are the recommended ones; this ADR stays Proposed until the operator answers:

1. Export as an OTLP push that is off until configured, plus a file download.
2. Export traces for assistant turns and plan lifecycles, with no prompt or answer text by default.

The same task closes feature map I7: an approver must see the raw change, not only an agent's
summary of it.

## Decision

1. **Spans are a projection, never a second log.** The hash-chained `audit` table stays the record
   of truth. Spans are computed from audit rows on demand, by a pure function, and are never
   stored. A span says which row it came from: every span carries `infra_plane.audit.seq` and
   `infra_plane.audit.hash`, so a reader can check it against the chain and the Audit page.
2. **Trace and span ids are deterministic.** A trace id is the first 16 bytes of the SHA-256 of
   a grouping key, and a span id is the first 8 bytes of the row's hash, both as lower-case hex.
   An export can be repeated and gives the same ids. The grouping key is, in order of
   precedence:
   - an assistant turn: `turn:<conversationId>:<turnId>`;
   - a plan lifecycle: `plan:<planId>`;
   - any other row: `row:<seq>`, a trace of one span.
3. **Naming follows the OpenTelemetry GenAI semantic conventions, pinned to v1.37.0.** The
   conventions are in development status and may rename attributes; moving the pin is an ADR
   amendment, a code change to the map, and a note in `docs/audit-export.md`. The map:
   - a turn's root span is `invoke_agent infra-plane` with `gen_ai.operation.name=invoke_agent`,
     `gen_ai.agent.name=infra-plane`, `gen_ai.conversation.id`, and `gen_ai.request.model` when a
     row of the turn records it;
   - each tool call in the turn is a child span `execute_tool <tool>` with
     `gen_ai.operation.name=execute_tool`, `gen_ai.tool.name`, `gen_ai.tool.call.id` when the
     row's arguments carry one, and the outcome as the span status (`allowed` and `succeeded`
     are OK, `refused` and `failed` are ERROR, `unknown` is unset);
   - a plan lifecycle is a root span `plan <action>` with the propose, approve, reject and apply
     rows as children;
   - attributes outside GenAI use the `infra_plane.*` namespace: `actor`, `surface`, `kind`,
     `target.*`, `vmid`, `plan_id`, `outcome`, `reason`, and `audit.seq`, `audit.hash`.
4. **No content by default.** Prompts and answer text are never in the audit table, so they are
   never exported. Tool arguments are left out unless the operator sets `IP_AUDIT_EXPORT_CONTENT=args`;
   the attribute `infra_plane.args` then carries the audit row's own `args`, which are already
   redacted when written (`redactSecrets`).
5. **A port with two adapters.** `AuditSpanExporterPort` takes a batch of spans and a deadline and
   returns an outcome. `otlp-http` sends OTLP/HTTP JSON to `<endpoint>/v1/traces`, with headers
   named by secret reference (an environment variable name or a file path; the value is never
   stored, logged or returned) and retry with backoff. `fake` is for tests and the demo.
6. **Push is at-least-once, in `seq` order, and off until configured.** `IP_AUDIT_EXPORT_FILE`
   (a realm section) holds the baseline settings; app records laid over the file change them in
   Settings, the way host access does (ADR-0043). A background job exports rows past a stored
   cursor. A trace is sent only when its last row is older than a settle window (default
   2 minutes), so a turn leaves as one trace. The cursor moves only after the collector accepts the
   batch, so a failure repeats it. The job reads the injected clock. Because ids are
   deterministic, a repeat is the same span, which a backend can de-duplicate.
7. **Download.** `GET /api/audit/export` returns OTLP JSON for a range (`from` and `to`, or
   `fromSeq` and `toSeq`). It returns at most 10,000 rows and says so when it stops short. It has
   the same right as reading the audit log: under Cedar, a person sees spans only for rows they
   may read. Reading and exporting the log are themselves audited as reads.
8. **Approval shows the raw change (I7).** Every approval surface shows the diff, command or
   labelled parameters read from the stored plan, and marks any summary written by an agent as
   agent-written, never as the only description. An approve request carries the plan's version;
   a plan that changed after it was shown is refused with `plan.changed`.

## Consequences

- No new store and no migration: the cursor and the settings are records in the generic `records`
  table. The audit log gains no field.
- A backend that receives pushes sees the same ids a download gives, so the two can be compared.
- A turn whose rows are still being written is held until the settle window passes. A turn that
  keeps going for hours is exported in the pieces the window allows, under one trace id.
- A plan proposed inside an assistant turn has its propose row in the turn's trace and its
  approve and apply rows in the plan's trace; both carry `infra_plane.plan_id`.
- The pinned conventions can move. The pin is one constant in code and one line in the docs.
- Operators who turn on `args` export send tool arguments to the collector, which they chose.

## References

- ADR-0005, ADR-0009, ADR-0043, ADR-0080, ADR-0085, ADR-0115
- `specs/123-audit-spans/`, `docs/audit-export.md`
- OpenTelemetry semantic conventions for generative AI: gen-ai-agent-spans and gen-ai-spans

## Operator decision

Accepted 2026-12-13 17:45Z. Evan picked "OTLP push, plus a file download" for the destination and "Turns and plans, no text by default" for span content, which is what this ADR describes.
