# Agent runtimes: run agent tasks on Hermes, Paperclip or OpenClaw

An agent runtime is a platform that runs an agent for you. infra-plane starts a task on one ("Check
this VM", an investigation), follows it, and shows its events on the run page. The runtime reaches
infra-plane's tools through the MCP address with its own agent key, so it can read and propose plans;
only an operator approves a plan (ADR-0008, ADR-0009, specs `052-agent-runtime` and
`079-more-agent-runtimes`).

Every runtime is an adapter behind one port, `AgentRuntimePort` (`packages/core/src/ports/agent-runtime.ts`).
The port does not change when a runtime is added (ADR-0072): what an adapter cannot do shows in its
`capabilities()` and throws `Unsupported`.

| Runtime   | Package                            | How events arrive                   | Cancel | Resume | How it is added                                   |
| --------- | ---------------------------------- | ----------------------------------- | ------ | ------ | ------------------------------------------------- |
| Hermes    | `packages/agent-runtime-hermes`    | polled (SSE read per poll)          | yes    | yes    | Settings, Agent runtimes (URL and key name)       |
| Paperclip | `packages/agent-runtime-paperclip` | polled                              | yes    | yes    | `IP_AGENT_RUNTIME=paperclip` and `IP_PAPERCLIP_*` |
| OpenClaw  | `packages/agent-runtime-openclaw`  | streamed over a WebSocket, buffered | yes    | yes    | `IP_AGENT_RUNTIME=openclaw` and `IP_OPENCLAW_*`   |
| Fake      | `packages/agent-runtime-fake`      | polled                              | yes    | yes    | demo only, `IP_AGENT_RUNTIME=fake`                |

One runtime at a time is the rule: `IP_AGENT_RUNTIME` selects the one that is configured at start-up
(added as a runtime record named `paperclip` or `openclaw`, with its key variable's name, never a
value). Several at once is out of scope.

## A real runtime needs the operator's go-ahead

Do not point infra-plane at a real Paperclip or OpenClaw until the operator has said so for that
runtime. Development and CI use the fixture servers in each adapter package. The wire names below are
taken from public documentation and are **assumptions until a live run** confirms them; each one lives
in the adapter's `src/fields.ts`, whose header lists the sources and the assumptions. Everything here
uses placeholders; put real values in deployment configuration, never in this repository.

## Settings, Agent runtimes

The table shows each runtime, its capabilities in words ("polls events, cancel, resume" or "streams
events, cancel, resume") and a **Check** button. Check makes one cheap read on the runtime (Paperclip:
read the company; OpenClaw: the gateway's `health`; Hermes: its capabilities) and shows `Reachable`, or
the port's code and fixed text, for example `Unreachable: the agent runtime could not be reached` or
`Forbidden`. The text never holds a URL or a key. A key variable that is not set shows
`NotConfigured` and names the variable.

The run page shows the runtime's name and kind. For Paperclip it also shows the issue's address as
text (built from `IP_PAPERCLIP_URL` and the issue id; it is not fetched and not a link).

## Paperclip

Paperclip models work as issues assigned to agents in a company. A run is an issue; the run's
reference is the issue id.

### Configure

| Variable                    | What it is                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `IP_AGENT_RUNTIME`          | `paperclip`.                                                                                    |
| `IP_PAPERCLIP_URL`          | Base URL of the server, for example `https://paperclip.example.internal` (no `/api`).           |
| `IP_PAPERCLIP_API_KEY`      | An agent API key (bearer token). Environment or `IP_PAPERCLIP_API_KEY_FILE` only; never logged. |
| `IP_PAPERCLIP_COMPANY`      | The company's id; issues are created in it.                                                     |
| `IP_PAPERCLIP_PROJECT`      | Optional. A project's id; issues are filed under it.                                            |
| `IP_PAPERCLIP_AGENT`        | The agent's id or shortname; issues are assigned to it.                                         |
| `IP_PAPERCLIP_FIXTURE_PORT` | Demo and e2e only: starts the built-in fixture Paperclip on this loopback port.                 |

A missing variable stops start-up with an error that names the variable only.

### What infra-plane does

- **Submit** creates one issue (`POST /api/companies/{company}/issues`) with the task as its
  description, a fenced `infra-plane-context` block holding the context ids, status `todo` and the
  agent as assignee. The idempotency key is stored as a key-value label on the issue (a digest of the
  key, not the key) and looked up first (`GET .../issues?kvLabel=infraplane.key=<digest>`), so a replay
  returns the same issue and creates no second one.
- **Get** reads the issue (`GET /api/issues/{id}`) and maps its status:

  | Paperclip status       | Run state                                                 |
  | ---------------------- | --------------------------------------------------------- |
  | `backlog`, `todo`      | `submitted`                                               |
  | `in_progress`          | `working`                                                 |
  | `in_review`, `blocked` | `input-required`                                          |
  | `done`                 | `completed`                                               |
  | `cancelled`            | `canceled`                                                |
  | anything else          | `working`, with a message event "Paperclip status: <raw>" |

  The result is the agent's last comment once the issue is done or waiting.
- **Events** are polled: every call rebuilds them from the issue's timestamps and its comments
  (`GET /api/issues/{id}/comments`). Comments by agents become `message` events, status changes become
  `status` events, ordered by time. `seq` is derived from event times, so a cursor survives between
  polls. A person's own comment (such as a Resume message) is not shown as the agent's. A comment
  that names an `urn:infra-plane:plan:...` plan id also yields `plan.proposed`.
- **Cancel** sets the issue `cancelled` (`PATCH /api/issues/{id}`); a finished issue is left alone.
- **Resume** works on an `input-required` run only (Conflict otherwise): one `PATCH` with
  `status: in_progress` and the message as `comment`.
- Capabilities: `stream: false`, `cancel: true`, `resume: true`.

### Assumed until a live run

From `docs/api/overview.md`, `issues.md`, `companies.md` and `authentication.md` in the public
`paperclipai/paperclip` repository (read 2026-12-12), these are documented: the `/api` base path, bearer
auth, the issue and comment endpoints above, the statuses and lifecycle, `kvLabels` and the `kvLabel`
list filter, and that `PATCH` accepts a `comment`. These are **assumed**:

- the camelCase timestamp names on an issue (`createdAt`, `startedAt`, `completedAt`, `cancelledAt`,
  `updatedAt`) and on a comment (`id`, `body`, `createdAt`, `authorAgentId`, `authorUserId`);
- that a list response is a bare array (an object holding one is accepted too);
- that the key's principal may create issues assigned to the agent and move a blocked issue back to
  `in_progress`;
- the issue address shown on the run page, `<base>/issues/<id>`;
- that the agent is asked, in the task, to name a plan it proposes by its URN in a comment.

### AI-guided setup checklist

Hand this to the operator's assistant. Do not run it against a real Paperclip without the operator's
go-ahead.

1. Ask the operator for the Paperclip base URL, the company, the agent (and project, if any). Do not
   ask for the key in chat; ask where it is stored.
2. Create an agent API key for an agent that may create and update issues in that company; store it in
   the deployment's secret store and expose it as `IP_PAPERCLIP_API_KEY` (or the `_FILE` form).
3. Set the five variables above; restart infra-plane; read the log for a configuration error (it names
   a variable, never a value).
4. In Settings, Agent runtimes: confirm the `paperclip` row, its capabilities, and press Check.
5. Register infra-plane's MCP address and an infra-plane agent key (shown once when the runtime was
   added; for a configured runtime, create one under Settings, Agent keys) in the Paperclip agent.
6. Start "Check this VM" on a test VM. Confirm one issue appears, the agent's comments show as
   messages, and the run completes. Starting it again must not create a second issue.
7. Compare what you saw with the assumptions above and report any difference to the maintainers, so
   `fields.ts` can be corrected.

### Fixture

`createPaperclipFixture` (exported by the package) is a small `node:http` server speaking the calls
above, with a scripted agent: reads of an issue move it one step (start, note, finish); a task that
contains `[blocked]` pauses it with a question until a comment arrives. The package's contract suite
and tests run against it. For the demo and e2e, `IP_PAPERCLIP_FIXTURE_PORT` makes the app start it:

```
docker compose -f deploy/compose.demo.yaml -f deploy/compose.paperclip.yaml up -d --build --wait
pnpm exec playwright test e2e/paperclip.spec.ts
```

The override replaces the demo's scripted agent, so the specs that walk it (`agents`, `investigator`)
belong to the default stack. The Paperclip spec skips itself on the default stack.

## OpenClaw

OpenClaw runs agents behind a gateway that speaks JSON frames over a WebSocket (and HTTP on the same
port). A run is a session; the run's reference is the session key, derived from the idempotency key.

### Configure

| Variable            | What it is                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------- |
| `IP_AGENT_RUNTIME`  | `openclaw`.                                                                                     |
| `IP_OPENCLAW_URL`   | The gateway URL: `ws`, `wss`, `http` or `https`, for example `wss://openclaw.example.internal`. |
| `IP_OPENCLAW_TOKEN` | The gateway token. Environment or `IP_OPENCLAW_TOKEN_FILE` only; never logged.                  |
| `IP_OPENCLAW_AGENT` | Optional. The agent id runs start as; unset: the gateway's default.                             |

### What infra-plane does

- **Connect**: opens one operator socket, answers the gateway's `connect.challenge` with a `connect`
  request (protocol 4, role `operator`, scopes `operator.read` and `operator.write`, the token), and
  waits for `hello-ok`. A refused token is `Forbidden`.
- **Submit**: `sessions.create` with a key derived from the idempotency key, `sessions.messages.subscribe`
  on that key, then `chat.send` with the task (and a line naming the context ids) and a derived
  idempotency key. A replay finds the same session and the gateway answers the duplicate `chat.send`
  with the cached acknowledgment, so no second turn starts.
- **Events** are buffered per run from the stream (`stream: true`): tool starts and results from
  `agent` events (`tool.started`, `tool.completed`, and `plan.proposed` when the tool is
  infra-plane's `plan_change`), the final assistant message from the `chat` event (`message`), and
  lifecycle (`status`). `chat` ending in `final`, `aborted` or `error` is `completed`, `canceled` or
  `failed`. Every `get` and `events` on a live run also asks for `chat.history`: frames arrive in
  order on one socket, so everything sent before that answer is already buffered.
- **Cancel**: `chat.abort`; a finished run is left alone. **Resume**: a follow-up `chat.send` in the
  same session, once the run's turn is over (Conflict before that).
- **Check**: the gateway's `health` read.
- **A dropped socket**: the next request reconnects once and subscribes again, and the run is settled
  from the history's `hasActiveRun`. If reconnecting fails, `get` reports the last known state and
  `events` reports one `error` event ("the connection to the runtime was lost").
- **A restart of infra-plane**: a reference not in memory is rebuilt from `chat.history`; an unknown
  session is `NotFound`.
- Capabilities: `stream: true`, `cancel: true`, `resume: true`.

### Assumed until a live run

From the docs the `openclaw` npm package (2026.12.10) ships under `docs/gateway`
(`protocol.md`, `protocol/transport.md`, `handshake.md`, `rpc-session-control.md`,
`rpc-bootstrap-and-events.md`; read 2026-12-12), these are documented: the frame shapes, the connect
handshake, `sessions.create`, `sessions.messages.subscribe`, `chat.send` (with its idempotency),
`chat.abort`, `chat.history` and its `sessionInfo.hasActiveRun`, the `health` method, and `chat` events
ending in `final`, `aborted` or `error`. These are **assumed**:

- a client id `infra-plane` and a shared token alone are accepted (a gateway that wants device
  pairing or a signed device identity will refuse the connection; that would be a live-run finding);
- the payload of a tool `agent` event (`stream: "tool"`, `data` with `phase` `start` or `result`,
  `name`, `toolCallId`, `args`, `result`) and of a lifecycle one (`stream: "lifecycle"`, `data.phase`);
- that `chat` events carry `sessionKey`, `runId` and a `message` with `content` as text or blocks;
- the shape of a `chat.history` reply (`messages` with `role`, and `sessionInfo`), and that an unknown
  session makes it fail with an error naming not-found;
- that `sessions.create` accepts a chosen `key` and adopts an existing one.

### AI-guided setup checklist

1. Ask the operator for the gateway URL and where its token is stored (not the token). Ask whether
   the gateway needs device pairing; this adapter does not do it.
2. Expose the token as `IP_OPENCLAW_TOKEN` (or the `_FILE` form) and set `IP_OPENCLAW_URL`; set
   `IP_OPENCLAW_AGENT` if a specific agent should run the tasks.
3. Set `IP_AGENT_RUNTIME=openclaw`, restart, and read the log for a configuration error (it names a
   variable only).
4. In Settings, Agent runtimes: confirm the `openclaw` row (capabilities "streams events, cancel,
   resume") and press Check.
5. Register infra-plane's MCP address and an agent key in the OpenClaw agent.
6. Start "Check this VM" on a test VM: tool rows and messages should stream in and the run should
   complete; Cancel on a running one should stop it.
7. Compare with the assumptions above and report any difference, so `fields.ts` can be corrected.

### Fixture

`createOpenClawFixture` (exported by the package) is a `ws` server that speaks the frames above: it
sends `connect.challenge`, checks the token, and runs a scripted agent that moves one step on each
`chat.history` (start and a tool call, the tool's result, the final message). `dropConnections()`
simulates a dropped socket. The package's contract suite and tests run against it; nothing needs a
real gateway.

## Hermes and the fake

Hermes is added in Settings, Agent runtimes, with its base URL and the **name** of the environment
variable that holds its API key (spec 052, ADR-0008; wire names settled in spec 060). The fake is the
demo's scripted agent (`IP_AGENT_RUNTIME=fake`), used by CI and the default e2e; it is not allowed when
`NODE_ENV=production`.

## Adding another runtime

A new adapter is a package that implements `AgentRuntimePort`, imports the core and (at most) one
transport library, keeps its wire names in `fields.ts`, ships a fixture server, and runs the shared
contract suite (`packages/core/test/contract/agent-runtime.contract.ts`) against it. Register its
factory in `apps/server/src/agent-runtime-wiring.ts` and add its kind to `AGENT_RUNTIME_KINDS`. If an
adapter cannot honour a method, say so in `capabilities()`; the port is not extended for one adapter.
