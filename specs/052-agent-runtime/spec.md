# Feature Specification: Agent-runtime port and the first adapter

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-54 · **Spec:** 052
**Status:** Draft. Open questions W2-OC-1 and W2-OC-2 are on decision cards to the operator; this
draft follows the recommended answers and is revised if the operator picks otherwise.

## Context

ADR-0008 puts agent runtimes behind a port in A2A vocabulary, with infra-plane owning schedules
and provisioning tools once per runtime through its MCP server and a runtime-specific key.
ADR-0009 gates every write at infra-plane's tools: an agent proposes with `plan_change`, the task
pauses in `input-required`, and infra-plane resumes it after the operator approves. ADR-0013
agent keys and ADR-0022 tool sets exist. The product spec places runs on the Agents page and a
run page (SPEC §10), a waiting run in the Inbox under This week, and runtimes in Settings
(§14.4). The Run family (additions proposal §1.2) is drawn: submitted, working, input-required,
completed, failed, canceled.

## Design decisions for this spec

- **D1. Port.** `AgentRuntimePort` in `packages/core/src/ports/agent-runtime.ts` with
  `submit(task, context, idempotencyKey)`, `get(runRef)`, `events(runRef, after?)`,
  `cancel(runRef)`, `resume(runRef, message)`, `capabilities()`. States are the six A2A states.
  Events are a closed union: `status`, `message` (text), `tool.started`, `tool.completed`
  (name, arguments, result summary), `plan.proposed` (plan id), `error`. Named "agent runtime"
  throughout to stay apart from the workload-runtime port.
- **D2. Adapters.** `packages/agent-runtime-fake` (scripted, deterministic; CI and e2e use it)
  and `packages/agent-runtime-hermes` (first real adapter, per ADR-0008 and the operator's pick).
  Hermes mapping: `POST /v1/runs` = submit (with `Idempotency-Key`), `GET /v1/runs/{id}` = get,
  `GET /v1/runs/{id}/events` (SSE) = events, `POST /v1/runs/{id}/stop` = cancel,
  `GET /v1/capabilities` = capabilities. Hermes statuses map: started/running -> working,
  waiting_for_approval -> input-required, completed -> completed, failed/interrupted -> failed,
  cancelled -> canceled, unknown -> working with a note. Resume on a finished Hermes run
  submits a follow-up run with `previous_response_id`, and infra-plane keeps one run id across
  both. Hermes `approval.request` is not used: infra-plane's MCP server is registered with
  `trust: full` (ADR-0009). The adapter is tested against recorded fixtures only; no live run
  in CI or in this card without the operator's go-ahead.
- **D3. Plan pause.** The adapter turns a `tool.completed` event for infra-plane's
  `plan_change` into `plan.proposed`. The core run service then holds the run in
  `input-required` ("waits on plan approval") even if the runtime finished its turn. Approving
  the plan on the plan page resumes the run with a message naming the approved plan id; the
  agent still applies it through `apply_change`, gated as today. A rejected or expired plan
  resumes the run with that outcome.
- **D4. Provisioning.** Settings > Agent runtimes lists configured runtimes. Adding one records
  its adapter kind, base URL and the name of the environment variable or secret that holds its
  API key (never the key itself), and issues an ADR-0013 agent key named for the runtime with
  the agent tool set (ADR-0022). The raw key is shown once, with the MCP address to register in
  the runtime. Every MCP call is already audited by key; a run's tool calls are those of its
  runtime's key during the run, plus the runtime's own events.
- **D5. Runs as records.** A run record holds runtime id, external ref, the task, context ids,
  state, events (bounded, append-only), plan ids, who started it, and timestamps. Runs are read
  through a run service, polled from the runtime by a background follower while non-terminal.
- **D6. First agent task (full slice, ADR-0004).** "Check this VM": a button on a VM page starts
  a run asking the agent to read the VM's state, snapshots, backups and recent timeline through
  MCP and report, proposing a plan if something needs a change. It carries the "starts a run"
  mark (SPEC §10; Q1 stays open, so no effect class is assigned and it is not a chat tool in this
  card). Only the operator starts it.
- **D7. Surfaces.** Agents page (runs newest first: Run pill, actor tag, what it was asked, tool
  call count). Run page (question, Run pill, timeline of events with tool rows, proposed plan
  with a link to the plan page, a notice when waiting, Cancel). A run in `input-required` is an
  inbox item kind `run.waiting` under This week via the inbox item-kind registry. The Run family
  pill is added to the design system. Hypotheses and runbooks stay with TASK-56 and TASK-77.

## User stories

### US1: Start a run and follow it (P1)
The operator presses "Check this VM" on a VM page. A run appears on the Agents page as
submitted, then working, with its tool calls arriving on the run page.

### US2: A plan pauses the run (P1)
When the agent proposes a plan, the run shows input required, an inbox item appears under This
week, and the run page links the plan. Approving the plan resumes the run; it completes.

### US3: Runtimes are configured, not assumed (P1)
With no runtime configured, "Check this VM" is disabled with a reason and Settings shows how to
add one. Adding the fake or Hermes runtime issues its key once. Revoking the key stops its tool
calls.

### US4: Cancel (P2)
Cancel on a working run moves it to canceled and stops the follower.

## Requirements

- R1 The core imports no runtime SDK; adapters live in their own packages (boundary check).
- R2 Submit is idempotent on the key; a retried start returns the same run.
- R3 Event history per run is bounded (oldest dropped with a marker) and every event is shown.
- R4 Runtime API keys are read from the environment or secret store by name; none in records,
  logs, audit or the repo.
- R5 An agent can never approve: approval stays an operator action on the plan page.
- R6 All new contracts are zod schemas in `packages/contracts`; errors use the shared codes.
- R7 The MCP tools/list golden file is unchanged.

## Success criteria

- SC1 With the fake runtime, the e2e walks US1 and US2 to a completed run.
- SC2 Hermes adapter tests cover every status mapping, SSE parse, idempotent replay and resume
  from recorded fixtures.
- SC3 The inbox shows `run.waiting` and drops it when the run resumes.

## Out of scope

Hypotheses and runbook loading (TASK-56), schedules and the `agent.run` job kind (TASK-38, Q1),
OpenClaw and Paperclip adapters (TASK-55), agent pull requests (TASK-57), starting runs from chat.
