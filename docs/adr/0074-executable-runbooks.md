---

number: 0074
title: Executable runbooks, Markdown cells that run infra-plane's own tools
date: 2026-12-12
status: Proposed
tags: [architecture, runbooks, gate, audit, agents]
---

# ADR-0074: Executable runbooks, Markdown cells that run infra-plane's own tools

## Context

Runbooks are Markdown documents infra-plane already finds and reads through its context sources
(spec 053 D5). A person reads one and does each step by hand, so nothing about the run is
recorded and no step meets the write gate. The board asks for runnable runbooks (TASK-77) without
a second place to author them and without a way around ADR-0009 (gate every write at the tool).

## Decision

1. **Format.** A runbook stays plain Markdown in its source. A runnable step is a fenced code
   block whose info string is `infra-plane` followed by `tool=<operation id>` and an optional
   `title="..."`. The body is the tool's input as YAML (JSON is valid YAML). An optional first
   `infra-plane-params` block declares inputs; cells reference them as `{{name}}`, substituted as
   strings only. A block that does not parse or names a tool a cell may not run shows as an invalid
   step with the reason; the rest of the document still runs. Any Markdown viewer shows the
   document as prose and code, so the runbook degrades to what it is today.
2. **Cells run tools, not shells.** A cell may name only an operation in the default tool set,
   minus `apply_change` and minus anything that only shapes a display. Read operations run at once.
   A record or change step shows its preview, runs only after the operator confirms, and a
   plan-producing operation creates a plan that is approved on its plan page like any other. A
   cell is never a second way to apply a plan. Every step is an ordinary `invokeOperation` call
   by the operator, so the audit entries, redaction and gates are the ones that call always meets;
   the run id rides in the entry's target.
3. **Runs are records, pinned to a version.** A start writes a `runbook-run` record: document id,
   source, the document version at start, parameters, actor, and one step per cell. A step records
   its times, resolved input, result summary and raw result (cut at 50,000 characters, marked),
   or the refusal code and message, its audit entry and, for a plan, the plan id and final state.
   The run keeps the cells it started with; a changed document is flagged on the run page and a
   new run uses the new version.
4. **Operators run; agents read.** `runbook_start_run`, `runbook_run_step` and `runbook_skip_step`
   are record operations in the operator-only list. `runbook_list`, `runbook_get` and
   `runbook_get_run` are reads in the default agent set.
5. **Future cell kinds.** Two kinds are named and not built. A host command cell would run a fixed
   command on a host through the host-actions port (ADR-0029 posture: declared commands only, no
   free shell) and must go through the plan gate. An agent step cell would hand a bounded task to
   an agent runtime and record its run. Each needs its own ADR; the `tool=` attribute and the
   `infra-plane` info string leave room for a `kind=` attribute without breaking existing cells.

## Consequences

- Runbook authors need no new tooling; the format is reviewable in a pull request.
- A step that writes cannot skip the gate, and an operator sees the same preview the assistant
  would show. The cost is one confirmation per writing step.
- A run waits on a plan until the plan is applied, rejected or expires; a rejected plan fails the
  step, which is then retried or skipped.
- Runbooks of a source with a different convention need no change: only blocks with the
  `infra-plane` info string are cells.
- An invalid block is visible, not silent, so an author learns of a typo at the first read.

## References

- Spec 118 (`specs/118-executable-runbooks/`), spec 053, spec 039.
- ADR-0009 (gate writes at the tool), ADR-0022 (capability registry), ADR-0011 (record ownership).
