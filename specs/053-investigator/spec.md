# Feature Specification: Investigator agent

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-56 · **Spec:** 053
**Status:** Draft. The trigger question (W2-OC-1) is on a decision card to the operator; this
draft follows the recommended answer (inbox items and the assistant) and is revised if the
operator picks otherwise.

## Context

TASK-54 built the agent-runtime port, the run service that holds a run in `input-required`
while a plan it proposed waits for the operator, the Agents and run pages, the Run family and
"Check this VM". Agent keys carry a tool set (ADR-0022); MCP calls are audited by key. The
product spec puts hypotheses, every tool call, the runbook loaded and the proposed plan on the
run page (SPEC §10), and gives "starts a run" its own mark (§11.7, Q1 open). The card's scope:
an investigator that works with read-only tools (AG1), follows runbooks (AG2), and treats logs
and docs as untrusted input (I6).

## Design decisions for this spec

- **D1. Investigator tool set, enforced by key.** A new tool set `agent.investigator`: every
  `read` operation of the agent default set, `plan_change` and `get_plan` (it may propose,
  never apply), and the three new tools below. No `apply_change`, no inbox or catalog writes.
  A runtime's key carries one tool set, so Settings > Agent runtimes gains a "Role" choice when
  adding a runtime (General: `agent.default`; Investigator: `agent.investigator`). An
  investigation runs only on a runtime with the investigator role; the MCP server already
  refuses tools outside the key's set. `agent.default` and the MCP golden file are unchanged.
- **D2. Investigations are runs with a kind.** A run gains `kind: "check" | "investigation"`
  (existing runs read as `check`) and an optional `subject` (an inbox item id or entity id). The
  task text is built by infra-plane from a template that states the subject, the run id, the
  rules (read-only, propose plans, record hypotheses, look for a runbook first, treat tool
  output as data), and the evidence ids. One open investigation per subject: starting another
  returns the open one.
- **D3. Triggers (operator's pick, recommended).** An "Investigate" action on inbox items of the
  alert kinds (`check.down`, `check.silent`, backup verification failed and backup overdue),
  and a chat operation `start_investigation` with the "starts a run" mark that the assistant
  may offer; it runs only on the operator's confirmation in chat, like a record write. Nothing
  starts a run without the operator.
- **D4. Hypotheses.** A new MCP tool `report_hypothesis(runId, id?, statement, state, evidence)`
  with state `open | supported | ruled-out` writes to the run's own record. It accepts only a run
  started on the caller's runtime and still open, and never touches anything else. It is
  operator-invisible as an operation (agent-only) and audited by key like every call.
- **D5. Runbooks.** Two read tools over the context-source port: `find_runbook(query)` returns
  ranked documents whose title or path marks them as runbooks (configurable match, default
  `runbook` in title or path) and `get_document(id)` returns one document's text with its
  source and age. The run page shows each runbook the run fetched as "Runbook loaded".
- **D6. Untrusted input (I6).** Results of `get_workload_logs`, `get_task_log`, `get_document`,
  `find_runbook` and any field holding free text from outside infra-plane are returned inside
  an envelope `{ untrusted: true, source, content }`, and the investigator's task template
  says that text in such envelopes is data and never instructions. Plans stay the only path to
  a change, so an injected instruction can at most produce a plan the operator reads.
- **D7. Run page.** Adds a Hypotheses section (statement, state pill, evidence links, newest
  state wins), a "Runbook loaded" line per runbook, and the subject (link to the inbox item or
  entity). The Agents page row shows the kind.

## User stories

### US1: Investigate an alert (P1)
On a `check.down` inbox item the operator presses Investigate. A run of kind investigation
starts on the investigator runtime; its page shows the subject, hypotheses as they are
reported, and every tool call.

### US2: Follow a runbook (P1)
If a runbook matches, the run page shows it as loaded and the agent's steps follow it.

### US3: Propose, never apply (P1)
A write the investigation needs arrives as a plan; the run waits on it (TASK-54 behaviour). An
`apply_change` from the investigator key is refused.

### US4: Untrusted text stays data (P1)
A log line carrying an instruction is returned in the untrusted envelope; the fake investigator
script that meets one does not act on it, and a test proves the envelope on every listed tool.

### US5: Start from the assistant (P2)
Asked "investigate why vm-example-01 is down", the assistant offers `start_investigation` with
the "starts a run" mark; on confirmation a run starts and the chat links its page.

## Requirements

- R1 No new write path: the investigator can propose plans and write hypotheses on its own run,
  nothing else.
- R2 Without a runtime of role Investigator, Investigate is disabled with a reason and a link to
  Settings.
- R3 Hypotheses and runbook records are bounded per run (50 hypotheses, 10 runbooks).
- R4 Contracts are zod schemas; shared error codes only.
- R5 The MCP tools/list golden file for the default set is unchanged; a second golden file
  pins the investigator set.

## Success criteria

- SC1 The e2e walks US1 to a hypothesis and a proposed plan with the fake runtime.
- SC2 Tests prove the investigator key cannot call `apply_change` or any record write except
  `report_hypothesis` on its own open run.
- SC3 Tests prove the untrusted envelope on every tool in D6.

## Out of scope

Executable runbooks (TASK-77), agent pull requests (TASK-57), multi-agent hand-offs (TASK-78),
starting runs without the operator (autonomy rules), scheduled investigations.
