# Feature Specification: Executable runbooks

**Feature branch:** `task-77-local` · **Card:** TASK-77 · **Spec:** 118 · **ADR:** 0074
**Status:** Draft. Builds on spec 053 (runbook search and document reads over the context-source
port), the operation registry and write gate (ADR-0009, ADR-0022), the audit log, and the steps
pattern and tool row of spec 039 (TASK-92).

## Context

Runbooks are Markdown documents that infra-plane already finds and reads through its
context sources (`DocumentService.findRunbooks`, `get`). Today a person reads one and does each
step by hand. This feature makes marked steps runnable inside infra-plane: each step's output is
recorded, write steps go through the normal plan gate, and the whole run is an audit artifact
(product SPEC sections 7.2, 10 and 14.4: Agents page Runbooks section, runbook page
`/agents/runbooks/:id`, and a Run action from an entity's Docs tab).

## Design decisions

- **D1. Format (operator pick, decision card 2026-12-12).** A runbook stays plain Markdown. A
  runnable step is a fenced code block whose info string is `infra-plane` followed by
  `tool=<operation_id>` and an optional `title="..."`. The block body is the tool's input as YAML
  (a JSON object is valid YAML). Everything else in the document is prose and renders as it does
  today. A block that does not parse, or names an unknown tool, shows as an invalid step with the
  reason and cannot run; the rest of the runbook still runs.
- **D2. What a cell may run (operator pick, decision card 2026-12-12).** Only infra-plane's own
  operations from the registry, within the default tool set. Read operations run at once. Record
  and write operations go through exactly the path an operator's chat call takes: the preview is
  shown, the operator confirms, and a plan-producing operation creates a plan that is approved on
  its plan page. No raw shell, no agent step in this version: ADR-0074 names them as future cell
  kinds.
- **D3. Parameters.** A runbook may declare inputs in a first `infra-plane-params` fenced block
  (YAML map of name to `{ description, default? }`). Cell inputs reference them as `{{name}}`
  (string substitution only, no expressions). The Run dialog asks for each param; the entity the
  run started from fills a param named `entity` (for example `vm:101`).
- **D4. A run.** Starting a run records a `runbook-run` record: runbook id, source, version (the
  document version at start), params, actor, started time, and one step per cell in document
  order with state `pending | running | succeeded | failed | skipped | waiting-plan`. Steps run
  one at a time, in order, each on the operator's "Run step" press; "Run to next write" runs
  consecutive read steps without stopping. An operator may skip a step (recorded with a reason).
  A failed step stops the run until it is retried or skipped.
- **D5. Recorded output.** Each step records its start and end time, the operation id, the
  resolved input, the result summary and the raw result (cut at 50,000 characters and marked so),
  or the refusal code and message, plus the audit entry id and, for a plan, the plan id and its
  final state. Secrets never enter a record: the operation's own result is what is stored, as the
  audit log stores it today.
- **D6. Version pinning.** A run is pinned to the version it started on. If the document changes
  while a run is open, the run page says so and keeps the pinned cells; a new run uses the new
  version.
- **D7. Operations.** `runbook_list` (read: runbooks found by the document service, with how
  many runnable steps each has), `runbook_get` (read: the parsed runbook), `runbook_get_run`
  (read: a run and its steps), `runbook_start_run` and `runbook_run_step` / `runbook_skip_step`
  (record; operator-only: OPERATOR_ONLY_OPERATIONS). Agents may read runbooks and runs; an agent
  running a runbook is a later card. Goldens and tool counts move accordingly.
- **D8. Pages.** Agents page gains a Runbooks section (title, source, runnable step count, last
  run). The runbook page `/agents/runbooks/:id` renders the Markdown with each runnable step as a
  step row (spec 039 steps pattern and tool row), its run history, and the open run's state. An
  entity's Docs tab shows "Run" next to a runbook that has runnable steps, which opens the Run
  dialog with `entity` filled.
- **D9. Audit and Timeline.** Each step's operation is audited as it is today with the run id in
  its target; start and finish of a run are audited (`runbook.run.started`, `runbook.run.finished`)
  and appear on the Timeline as one item per run linking to the run.
- **D10. Demo and fakes.** The demo context source gains one runbook with a params block, two
  read steps, one plan-producing write step on a demo VM that is stopped and on node-b (so other
  e2e walks are not disturbed), and one invalid block.
- **D11. Live use.** Running a runbook whose write steps touch the real Proxmox host or real
  repositories follows the existing gates; nothing here bypasses them. The first live run is done
  with Evan (wave-3 runbook W3-OC-3).

## Success criteria

- **SC1** The parser finds every `infra-plane` block in order, reads params, substitutes
  `{{name}}`, and reports invalid blocks with a reason without stopping the others.
- **SC2** A read step runs and records summary and raw result; a refusal records code and message.
- **SC3** A write step shows the preview; confirming creates the plan; the step waits until the
  plan settles and records its final state.
- **SC4** Steps run in order; a failed step stops the run until retry or skip; skip records a
  reason.
- **SC5** A run is pinned to its document version; a changed document is flagged on the run page.
- **SC6** Runbook start/step/skip are refused for agents; list/get/get_run work for agents.
- **SC7** Agents page lists runbooks; the runbook page shows steps and run history; an entity Docs
  tab offers Run with `entity` filled; the Timeline shows the run.
- **SC8** e2e walks the demo runbook from a VM's Docs tab to a finished run. Existing tests,
  goldens (updated) and contract suites pass.
- **SC9** docs: a runbook-format page (`docs/runbooks.md`) with the cell syntax, params and what a
  cell may run.
