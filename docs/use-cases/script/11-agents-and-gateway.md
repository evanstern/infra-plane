# Script: K. Agents and the gateway

This file expects the demo stack from a clean seed, signed in as the **Owner** in the browser, with a
terminal open at the repository root. The agent is played from the terminal over MCP. Every test that
needs a key names its tier. Keys are made in Settings and kept in the shell variable `IP_AGENT_KEY`,
never on the command line: `pnpm` echoes its command line, so `pnpm demo:mcp --key ...` would show the
key. Tests run top to bottom. Gaps are in [gaps/lane-5.md](gaps/lane-5.md).

How the agent is driven:

- **One tool call over `/mcp`:** `pnpm demo:mcp <tool> '<json arguments>'`. It prints the answer as
  pretty JSON, or the refusal on stderr and exits 1. It only calls tools; it cannot list them.
- **Anything else over `/mcp`** (listing tools, no key): `curl`, as in K01-S1 row 3.
- **The gateway** (`/mcp/gateway/...`): `curl` only; `pnpm demo:mcp` always posts to `/mcp`.
  The shape used in every gateway row:
  `curl -s localhost:8080/mcp/gateway/demo -H "authorization: Bearer $IP_AGENT_KEY" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '<json-rpc body>'`
- **Changing the world:** the demo has no Cedar policy file, no tool search, no limits, no guard and no
  delegation adapter. A test that needs one gives a small override file, written under `/tmp/ip-demo`
  (outside the repository), and starts the app with it:
  `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/<name>.yaml up -d app`.
  The Reset of such a test is always `docker compose -f deploy/compose.demo.yaml up -d app` (this drops
  the override; the database and the keys stay).
- **The audit page:** `/audit`. The default "Show" is "Changes and decisions"; choose "Everything" to
  see reads. "Surface" has `ui`, `mcp`, `Gateway`, `system`. Choose "Filter" after each change.

---

### K01-S1 Read

| Use case  | Actor            | Help note | e2e today                                  | Automate |
| --------- | ---------------- | --------- | ------------------------------------------ | -------- |
| UC-K01 S1 | Agent; Agent key | agents    | mcp-gateway.spec.ts, authorization.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=agent-keys`
**Setup:** none

| #   | Do                                                                                                                                                                                                                 | Expect                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | In "Create a key" fill "Name" `demo-reader`, leave "Tier" at `read-only`; choose "Create key"                                                                                                                      | A card "Key created: demo-reader" with "Copy this key now. It will not be shown again."                                   |
| 2   | Choose "Copy". In the terminal run `read -rs IP_AGENT_KEY && export IP_AGENT_KEY` and paste                                                                                                                        | Nothing prints. Choose "Dismiss" in the browser; the key is gone from the page                                            |
| 3   | Run `curl -s localhost:8080/mcp -H "authorization: Bearer $IP_AGENT_KEY" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'` | A JSON answer listing tools such as `whoami`, `list_vms`, `get_vm`; no `plan_change`, no `apply_change` (a read-only key) |
| 4   | Run `pnpm demo:mcp whoami`                                                                                                                                                                                         | `{ "keyId": "...", "name": "demo-reader" }`                                                                               |
| 5   | Run `pnpm demo:mcp get_vm '{"vmid":9001}'`                                                                                                                                                                         | JSON with the VM `demo-web`, its state `running` and a `configDigest`                                                     |
| 6   | Open `/audit`, set "Show" to "Everything", "Surface" to `mcp`, choose "Filter"                                                                                                                                     | A row with tool `get_vm`, outcome `succeeded`, target `{ "vmid": 9001 }`                                                  |
| 7   | Read the "Actor" cell of that row                                                                                                                                                                                  | It names the key `demo-reader` as an agent                                                                                |

**Reset:** none (the key `demo-reader` and `IP_AGENT_KEY` stay for K01-S2 and K01-S3)
**Notes:** Row 1 to 2 is the key-handling pattern for every test here. The key shows in the browser card until "Dismiss", so keep that window off a shared screen. Reads repeated within a window are written once, so run row 5 once.

---

### K01-S2 No key or revoked key (failure)

| Use case  | Actor            | Help note | e2e today                          | Automate |
| --------- | ---------------- | --------- | ---------------------------------- | -------- |
| UC-K01 S2 | Agent; Agent key | agents    | mcp-gateway.spec.ts (gateway side) | yes      |

**Start:** K01-S1 done · `IP_AGENT_KEY` holds `demo-reader`
**Setup:** none

| #   | Do                                                                                                                                                                           | Expect                                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | Run `curl -s -i localhost:8080/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'` | `HTTP/1.1 401` with a `WWW-Authenticate: Bearer` header; no tools                                                        |
| 2   | In `/settings?open=agent-keys` choose "Edit demo-reader", then "Revoke demo-reader"                                                                                          | The line reads "Revoked"                                                                                                 |
| 3   | Run `pnpm demo:mcp whoami`                                                                                                                                                   | `HTTP 401, error invalid_token: agent key invalid or revoked` (stderr), exit 1                                           |
| 4   | Open `/audit`, "Show" "Everything", "Surface" `mcp`, choose "Filter"                                                                                                         | Rows with tool `POST /mcp`, outcome `refused`, reason "no agent key" and "agent key invalid or revoked", actor anonymous |

**Reset:** `unset IP_AGENT_KEY`; make a new key in K01-S3 if needed
**Notes:** An operator's session cookie is also refused on `/mcp` (401, "operator session cookies are not accepted on /mcp; use an agent key").

---

### K01-S3 Out of tier

| Use case  | Actor            | Help note | e2e today             | Automate |
| --------- | ---------------- | --------- | --------------------- | -------- |
| UC-K01 S3 | Agent; Agent key | agents    | authorization.spec.ts | yes      |

**Start:** demo seed · signed in as Owner
**Setup:** make a new read-only key `demo-reader-2` as in K01-S1 rows 1 to 2

| #   | Do                                                                                       | Expect                                                                                                                                                       |
| --- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Run `pnpm demo:mcp plan_change '{"action":"vm.reboot","vmid":9001}'`                     | Refused (stderr, exit 1). In the code the tool is not offered to the key, so the error says the tool is not found; GAP-L5-13 (no audit row, no tier message) |
| 2   | Run `pnpm demo:mcp apply_change '{"planId":"urn:infra-plane:plan:none"}'`                | Refused the same way                                                                                                                                         |
| 3   | Open `/inbox`                                                                            | No new plan from the key                                                                                                                                     |
| 4   | In "Agent keys" choose "Edit demo-reader-2"; set "Tier of demo-reader-2" to `reversible` | The line reads "Tier reversible, ..."                                                                                                                        |
| 5   | Run row 1 again                                                                          | A plan comes back (see K02-S1)                                                                                                                               |

**Reset:** set the tier back to `read-only`; open the plan in `/inbox` and reject it ("Reject")
**Notes:** Record exactly what row 1 prints. The scene says "refused"; the audit part is a gap.

---

### K02-S1 Propose

| Use case  | Actor        | Help note              | e2e today                           | Automate |
| --------- | ------------ | ---------------------- | ----------------------------------- | -------- |
| UC-K02 S1 | Agent; Owner | agents, approve-a-plan | agents.spec.ts (the scripted agent) | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=agent-keys`
**Setup:** create a key `demo-planner` with "Tier" `reversible` (as K01-S1 rows 1 to 2)

| #   | Do                                                                   | Expect                                                                           |
| --- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | Run `pnpm demo:mcp plan_change '{"action":"vm.reboot","vmid":9001}'` | JSON of a plan: an `id` like `urn:infra-plane:plan:...`, status `pending`        |
| 2   | Open `/inbox`                                                        | An item for the new plan, "Needs you"                                            |
| 3   | Open the plan                                                        | The proposer reads `demo-planner` (an agent key), status "pending"               |
| 4   | Open `/audit`, "Surface" `mcp`, choose "Filter"                      | A row `plan_change`, outcome `succeeded`, with the plan id; the actor is the key |
| 5   | Run `pnpm demo:mcp get_plan '{"planId":"<the id>"}'`                 | The same plan, status `pending`; nothing was applied                             |

**Reset:** reject the plan on its page ("Reject")
**Notes:** `vm.reboot` is a reversible action, so a `reversible` key may propose it.

---

### K02-S2 Agent tries to approve (failure)

| Use case  | Actor | Help note              | e2e today | Automate |
| --------- | ----- | ---------------------- | --------- | -------- |
| UC-K02 S2 | Agent | agents, approve-a-plan | none      | yes      |

**Start:** K02-S1 row 1 done (a pending plan `<id>`) · `IP_AGENT_KEY` is `demo-planner`
**Setup:** raise the key to the top: "Edit demo-planner", "Tier of demo-planner" `destructive`

| #   | Do                                                                   | Expect                                                                                            |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | Run `pnpm demo:mcp approve '{"planId":"<id>"}'`                      | Refused: there is no approve tool; the error says the tool is not found. GAP-L5-13 (no audit row) |
| 2   | Run `pnpm demo:mcp apply_change '{"planId":"<id>"}'`                 | Refused: the plan is not approved (a pending plan cannot be applied)                              |
| 3   | Open `/audit`, "Surface" `mcp`, "Outcome" `refused`, choose "Filter" | A row `apply_change` with outcome `refused` and a reason                                          |
| 4   | Open the plan page                                                   | Status "pending"; unchanged                                                                       |
| 5   | Run the `curl` of K01-S1 row 3 with this key                         | The list holds `plan_change` and `apply_change` but no tool named `approve` or `reject`           |

**Reset:** reject the plan; set the key's tier back to `reversible`
**Notes:** An approval exists only on the plan page (`packages/core/src/app/operations/plans.ts`, header). A policy also forbids agents the actions `plan.approve` and `settings.manage` (`docs/authorization.md`, base policies); no tool reaches them.

---

### K02-S3 Runbook host command

| Use case  | Actor        | Help note | e2e today | Automate |
| --------- | ------------ | --------- | --------- | -------- |
| UC-K02 S3 | Agent; Owner | agents    | none      | yes      |

**Start:** as K02-S2 (`demo-planner`, `destructive`)
**Setup:** none

| #   | Do                                                                           | Expect                                                                              |
| --- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Run `pnpm demo:mcp plan_change '{"action":"host.command","host":"vm:9004"}'` | Refused: "forbidden: host.command plans are made only by an operator's runbook run" |
| 2   | Open `/inbox`                                                                | No new plan                                                                         |
| 3   | Open `/audit`, "Surface" `mcp`, "Outcome" `refused`, choose "Filter"         | A row `plan_change`, outcome `refused`, with the same reason                        |
| 4   | Open `/agents#runbooks`, run the demo runbook as Owner                       | The run proposes its `host.command` plan; this is the only way one is made          |

**Reset:** reject the runbook's plan
**Notes:** If row 1 prints a validation error about fields, adjust the arguments and record it: the check on `host` comes before the refusal.

---

### K03-S1 Relay

| Use case  | Actor               | Help note    | e2e today           | Automate |
| --------- | ------------------- | ------------ | ------------------- | -------- |
| UC-K03 S1 | Agent; MCP upstream | tool-bundles | mcp-gateway.spec.ts | partly   |

**Start:** demo seed · signed in as Owner · at `/settings?open=agent-keys`
**Setup:** create a key `demo-gateway` with "MCP servers (optional)" `demo` and "Tier" `read-only`; copy it into `IP_AGENT_KEY` (K01-S1 rows 1 to 2). A key reaches only the servers it lists.

| #   | Do                                                                                                                     | Expect                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Run the gateway `curl` (see the top) with `-d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'` on `/mcp/gateway/demo` | Tools `echo`, `stats`, `restart_thing` (plain names; the scene expects `<server>__<tool>`: GAP-L5-14)                                            |
| 2   | `curl -s localhost:9508/upstream/calls -X DELETE`                                                                      | Empty answer, status 204                                                                                                                         |
| 3   | Call `echo`: `-d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"echo","arguments":{"text":"hi"}}}'`  | A result whose content holds `hi`                                                                                                                |
| 4   | `curl -s localhost:9508/upstream/calls`                                                                                | `{ "calls": [ { "method": "tools/call", "tool": "echo" } ] }` (the call reached the upstream)                                                    |
| 5   | Call a tool the policy does not allow: `"name":"wipe_thing"`                                                           | A JSON-RPC error whose data holds `gateway.tool_not_allowed`: "The gateway policy does not allow that tool."; `/upstream/calls` does not list it |
| 6   | Open `/audit`, "Surface" `Gateway`, "Show" "Everything", choose "Filter"                                               | Rows `gateway.initialize`/`gateway.tools/list`/`gateway.tools/call` and one `gateway.tool_not_allowed`; the text `hi` appears nowhere            |
| 7   | Make a key `demo-bare` with "MCP servers" empty; repeat row 1 with it                                                  | HTTP 403 with `gateway.not_allowed`: "This key may not reach that MCP server."                                                                   |

**Reset:** none (the keys stay); `unset IP_AGENT_KEY` at the end
**Notes:** In Settings "Edit" on `demo` > "Allowed tools" can take `restart_thing` out; row 3 with that tool is then refused (J11-S2).

---

### K03-S2 Bundle

| Use case  | Actor        | Help note    | e2e today | Automate |
| --------- | ------------ | ------------ | --------- | -------- |
| UC-K03 S2 | Agent; Owner | tool-bundles | none      | partly   |

**Start:** K03-S1 done (`IP_AGENT_KEY` is `demo-gateway`)
**Setup:** in `/settings?open=mcp-servers` add the bundle `triage` with the tool `ext.demo.echo` (J11-S3 rows 2 to 5, with only that one row)

| #   | Do                                                  | Expect                                                                                     |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Choose "Edit" on `triage`                           | "Endpoint" reads `/mcp/gateway/bundle/triage`                                              |
| 2   | `curl` that path with `tools/list`                  | One tool, named `demo__echo`                                                               |
| 3   | Call `demo__echo` with `{"text":"hi"}`              | A result holding `hi`                                                                      |
| 4   | Call `demo__stats`                                  | An error whose data holds `gateway.not_in_bundle`: "That tool is not part of this bundle." |
| 5   | Call plain `echo`                                   | The same refusal (an unqualified name is refused)                                          |
| 6   | `curl -s localhost:9508/upstream/calls`             | Only the call of row 3 reached the upstream                                                |
| 7   | Open `/audit`, "Surface" `Gateway`, choose "Filter" | A refused row with `gateway.not_in_bundle`                                                 |

**Reset:** "Edit bundle triage" > "Remove"; `curl -s localhost:9508/upstream/calls -X DELETE`
**Notes:**

---

### K03-S3 Tool search

| Use case  | Actor | Help note    | e2e today | Automate |
| --------- | ----- | ------------ | --------- | -------- |
| UC-K03 S3 | Agent | tool-bundles | none      | partly   |

**Start:** K03-S1 done
**Setup:** tool search is off in the demo. Turn it on: `mkdir -p /tmp/ip-demo && printf 'services:\n  app:\n    environment:\n      IP_GATEWAY_TOOL_SEARCH: "on"\n      IP_GATEWAY_TOOL_SEARCH_ADAPTER: lexical\n' > /tmp/ip-demo/search.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/search.yaml up -d app`. Sign in again if asked.

| #   | Do                                                                                                           | Expect                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| 1   | `tools/list` on `/mcp/gateway/demo`                                                                          | The three tools and `gateway__search_tools`                                                                          |
| 2   | Call `gateway__search_tools` with `{"query":"restart a thing"}`                                              | Results (name, description, score, inputSchema) with `restart_thing` first; only tools the key may call              |
| 3   | Open `/settings?open=mcp-servers`                                                                            | The sentence under "Tool bundles" says "Tool search is on."                                                          |
| 4   | Open `/audit`, "Surface" `Gateway`, "Show" "Everything", choose "Filter"; hover the Target of the search row | The entry holds the adapter and the length of the question (`searchQueryLength`: 16), not the text "restart a thing" |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** Where the length shows (target or elsewhere) was not read from the page code; write it in Notes.

---

### K03-S4 Rate limited (failure)

| Use case  | Actor | Help note    | e2e today | Automate |
| --------- | ----- | ------------ | --------- | -------- |
| UC-K03 S4 | Agent | tool-bundles | none      | partly   |

**Start:** K03-S1 done
**Setup:** the demo sets no limit. Set one: `mkdir -p /tmp/ip-demo && printf 'services:\n  app:\n    environment:\n      IP_GATEWAY_RATE_PER_CALLER: "2"\n' > /tmp/ip-demo/rate.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/rate.yaml up -d app`. The bucket holds 2 calls and fills at 2 a minute.

| #   | Do                                                                       | Expect                                                                                                                                  |
| --- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Call `echo` on `/mcp/gateway/demo` twice, fast                           | Both answer                                                                                                                             |
| 2   | Call `echo` a third time with `curl -i`                                  | `HTTP/1.1 429`, header `Retry-After: <seconds>`, error text "Too many calls; slow down and try again shortly." (`gateway.rate_limited`) |
| 3   | Call `tools/list` right after                                            | It answers (lists do not count)                                                                                                         |
| 4   | Wait for the `Retry-After` seconds; call `echo`                          | It answers                                                                                                                              |
| 5   | Open `/audit`, "Surface" `Gateway`, "Outcome" `refused`, choose "Filter" | A row with the reason `rate_limited`                                                                                                    |
| 6   | Open `/settings?open=mcp-servers`, "Edit" on `demo`                      | "Limits" reads "2 calls a minute per caller, burst 2 (default)"                                                                         |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** The count is per app process; a restart empties the bucket.

---

### K03-S5 Upstream slow or down (failure)

| Use case  | Actor               | Help note    | e2e today           | Automate |
| --------- | ------------------- | ------------ | ------------------- | -------- |
| UC-K03 S5 | Agent; MCP upstream | tool-bundles | mcp-gateway.spec.ts | yes      |

**Start:** K03-S1 done
**Setup:** none. The control port is 9508.

| #   | Do                                                               | Expect                                                                                                               |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | `curl -s -X POST localhost:9508/upstream/down`                   | Status 204                                                                                                           |
| 2   | Call `echo` on `/mcp/gateway/demo`                               | An error whose data holds `gateway.upstream_unreachable`: "The MCP server could not be reached." in under 15 seconds |
| 3   | `curl -s -X DELETE localhost:9508/upstream/down`                 | Status 204                                                                                                           |
| 4   | Call `echo`                                                      | It answers                                                                                                           |
| 5   | `curl -s -X POST localhost:9508/upstream/slow -d '{"ms":20000}'` | Status 204                                                                                                           |
| 6   | Call `echo` (it waits the server's timeout, 15 s by default)     | An error whose data holds `gateway.upstream_timeout`: "The MCP server did not answer in time."                       |
| 7   | Open `/audit`, "Surface" `Gateway`, choose "Filter"              | Rows with `gateway.upstream_unreachable` and `gateway.upstream_timeout`, outcome failed                              |
| 8   | `curl -s -X DELETE localhost:9508/upstream/slow`                 | Status 204                                                                                                           |

**Reset:** rows 3 and 8
**Notes:** To make row 6 quick, add a second server with "Timeout (ms)" `300` (J11-S1 form) and list it in the key.

---

### K03-S6 Pass-through tools in the assistant

| Use case  | Actor                          | Help note                    | e2e today                  | Automate |
| --------- | ------------------------------ | ---------------------------- | -------------------------- | -------- |
| UC-K03 S6 | Owner; Assistant; MCP upstream | effect-classes, tool-bundles | pass-through-tools.spec.ts | yes      |

**Start:** demo seed · signed in as Owner · at `/estate` · window wider than 1000 px
**Setup:** none. The demo offers `echo` and `stats` as read, `restart_thing` as change.

| #   | Do                                                  | Expect                                                                                             |
| --- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | Choose the "Assistant" button in the header         | The panel opens                                                                                    |
| 2   | Open the context bar's "Tools here"                 | A group `demo` listing `ext.demo.stats` and `ext.demo.restart_thing` with their effect class       |
| 3   | Ask "demo ext stats"                                | A table with `widgets` and `uptimeDays`; no plan                                                   |
| 4   | Ask "demo ext restart widget-7"                     | A plan block naming `restart_thing`; the upstream has not been called (`/upstream/calls` is empty) |
| 5   | Read the link under the block                       | "Exactly what will run" opens `/plans/<id>#raw`                                                    |
| 6   | Open `/audit`, "Surface" `Gateway`, choose "Filter" | A row for `ext.demo.stats` with the surface `assistant`, no arguments                              |

**Reset:** reject the plan from row 4; `curl -s -X DELETE localhost:9508/upstream/calls`
**Notes:** An agent key sees the same tools on `/mcp` as `ext_demo_stats` only when its "Pass-through tools (optional)" lists `demo` and its "MCP servers" lists `demo`.

---

### K04-S1 Forbid

| Use case  | Actor                    | Help note      | e2e today | Automate |
| --------- | ------------------------ | -------------- | --------- | -------- |
| UC-K04 S1 | Owner (writes it); Agent | write-a-policy | none      | partly   |

**Start:** K02-S1 done (`IP_AGENT_KEY` is `demo-planner`, tier `reversible`)
**Setup:** the demo sets no policy file (`IP_AUTHZ_POLICY_FILE` is unset) though `IP_AUTHZ=cedar` is on. Write a policy and mount it:
`mkdir -p /tmp/ip-demo && printf '@id("no-reboot-vm-9001")\n@reason("vm 9001 is never rebooted by an agent key")\nforbid (principal is AgentKey, action == Action::"tool:plan_change", resource)\nwhen { context has input && context.input.action == "vm.reboot" && context.input has vmid && context.input.vmid == 9001 };\n' > /tmp/ip-demo/policy.cedar`
then `printf 'services:\n  app:\n    environment:\n      IP_AUTHZ_POLICY_FILE: /srv/demo/policy.cedar\n    volumes:\n      - /tmp/ip-demo/policy.cedar:/srv/demo/policy.cedar:ro\n' > /tmp/ip-demo/policy.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/policy.yaml up -d app`

| #   | Do                                                                                                                                                        | Expect                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open `/settings?open=people`; read the first line                                                                                                         | "Engine: cedar." and "Policy files: ..." naming the file                                                                    |
| 2   | Run `pnpm demo:mcp plan_change '{"action":"vm.reboot","vmid":9001}'`                                                                                      | Refused: "vm 9001 is never rebooted by an agent key (no-reboot-vm-9001)" (the @reason, then the policy id)                  |
| 3   | Run `pnpm demo:mcp plan_change '{"action":"vm.reboot","vmid":9003}'`                                                                                      | A plan comes back (the policy names only 9001)                                                                              |
| 4   | Open `/audit`, "Show" "Everything", choose "Filter"                                                                                                       | A row `authz.denied`, outcome `refused`, reason with the @reason and `(no-reboot-vm-9001)`; the row for 9003 has no refusal |
| 5   | In "Check access" (`/settings?open=people`) fill "Principal id" with the key's id, "Action to check" `change`                                             | The check says what the base policies allow (it asks without the tool's arguments, so it does not show this policy)         |
| 6   | Replace the policy by one with no `when` (an unconditional forbid on `tool:plan_change`) and restart as above; list tools with the `curl` of K01-S1 row 3 | `plan_change` is no longer listed; a call says the tool is not found, not the @reason; GAP-L5-15                            |

**Reset:** reject the plan of row 3; `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** The scene as written ("a `forbid` on `tool:plan_change` for agent keys") hides the tool instead of refusing it with the reason. The reason shows only when the policy also looks at `context.input`.

---

### K04-S2 Tainted turn

| Use case  | Actor            | Help note             | e2e today | Automate |
| --------- | ---------------- | --------------------- | --------- | -------- |
| UC-K04 S2 | Owner; Assistant | write-a-policy, guard | none      | partly   |

**Start:** demo seed · signed in as Owner · window wider than 1000 px
**Setup:** the guard and the policy are both off in the demo. Write the policy `printf '@id("no-writes-when-tainted")\n@reason("this turn read untrusted content")\nforbid (principal, action in Action::"change", resource) when { context.taint == "tainted" };\n' > /tmp/ip-demo/policy.cedar` (after `mkdir -p /tmp/ip-demo`), then `printf 'services:\n  app:\n    environment:\n      IP_GUARD: fake\n      IP_AUTHZ_POLICY_FILE: /srv/demo/policy.cedar\n    volumes:\n      - /tmp/ip-demo/policy.cedar:/srv/demo/policy.cedar:ro\n' > /tmp/ip-demo/taint.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/taint.yaml up -d app`. Sign in again.

| #   | Do                                                  | Expect                                                                                                                                 |
| --- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Open the "Assistant" panel; ask "restart demo-web"  | A plan block for the restart (a clean turn)                                                                                            |
| 2   | Reject that plan                                    | Status "rejected"                                                                                                                      |
| 3   | Ask "restart demo-web [[guard:flag]]"               | The turn is marked tainted; the proposal is refused with "this turn read untrusted content (no-writes-when-tainted)" and no plan block |
| 4   | Open `/audit`, "Show" "Everything", choose "Filter" | A row `authz.denied` with the policy id, and the turn's rows carry the guard mark                                                      |
| 5   | Open `/settings?open=answer-quality`                | The "Guard" line reads "Guard on: fake. No eval run yet."                                                                              |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** `docs/help/write-a-policy.md` says taint is "always clean today"; the code taints a turn after a flag (GAP-L5-16, a stale help note). The scripted demo model may not propose from a message with the marker; if row 3 gives a plan, write that in Notes and try the marker in a tool result instead (`demo ext echo [[guard:flag]]`, then ask to restart in the same turn).

---

### K04-S3 Log-only

| Use case  | Actor        | Help note      | e2e today | Automate |
| --------- | ------------ | -------------- | --------- | -------- |
| UC-K04 S3 | Owner; Agent | write-a-policy | none      | partly   |

**Start:** K02-S1 done (`IP_AGENT_KEY` is `demo-planner`)
**Setup:** write `printf '@id("trial-no-reboots")\n@mode("log-only")\nforbid (principal is AgentKey, action == Action::"tool:plan_change", resource)\nwhen { context has input && context.input.action == "vm.reboot" };\n' > /tmp/ip-demo/policy.cedar` and start the app with the `policy.yaml` of K04-S1.

| #   | Do                                                                   | Expect                                                                                                                             |
| --- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Run `pnpm demo:mcp plan_change '{"action":"vm.reboot","vmid":9001}'` | A plan comes back (nothing is refused)                                                                                             |
| 2   | Open `/audit`, "Show" "Everything", choose "Filter"                  | A row `authz.would_deny` (outcome `allowed`, reason "a log-only policy would have denied this call") beside the `plan_change` row  |
| 3   | Read the row's target                                                | It names the action `tool:plan_change` and the tool; the policy id `trial-no-reboots` is in the row's data (hover the Target cell) |
| 4   | Open the plan                                                        | Pending, as in K02-S1                                                                                                              |

**Reset:** reject the plan; `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** The policy id may not show in the table cell; if it does not, write that in Notes.

---

### K04-S4 Bad policy (failure)

| Use case  | Actor | Help note      | e2e today | Automate |
| --------- | ----- | -------------- | --------- | -------- |
| UC-K04 S4 | Owner | write-a-policy | none      | no       |

**Start:** demo seed running
**Setup:** write `mkdir -p /tmp/ip-demo && printf '@id("bad-coarse")\nforbid (principal, action == Action::"change", resource);\n' > /tmp/ip-demo/policy.cedar`, then use the `policy.yaml` of K04-S1.

| #   | Do                                                                                     | Expect                                                                                                                                                                                                                             |
| --- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Run `docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/policy.yaml up -d app` | The app container does not become healthy                                                                                                                                                                                          |
| 2   | Run `docker compose -f deploy/compose.demo.yaml logs app --tail 20`                    | A start-up error naming the policy `bad-coarse` and the text: `compares action == Action::"change", which no longer matches the tool calls inside that action; write action in Action::"change" (see docs/help/write-a-policy.md)` |
| 3   | Open `http://localhost:8080`                                                           | The app does not answer                                                                                                                                                                                                            |
| 4   | Change `==` to `in` in the policy file; run row 1 again                                | The app starts                                                                                                                                                                                                                     |

**Reset:** `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** Row 2's wording is from `packages/authz-cedar/src/index.ts`; the log may wrap it.

---

### K05-S1 Delegated token

| Use case  | Actor                      | Help note  | e2e today | Automate |
| --------- | -------------------------- | ---------- | --------- | -------- |
| UC-K05 S1 | Agent; Owner; MCP upstream | delegation | none      | partly   |

**Start:** K03-S1 done (`IP_AGENT_KEY` is `demo-gateway`)
**Setup:** turn the fake adapter on: `mkdir -p /tmp/ip-demo && printf 'services:\n  app:\n    environment:\n      IP_DELEGATION_ADAPTERS: fake\n' > /tmp/ip-demo/delegation.yaml && docker compose -f deploy/compose.demo.yaml -f /tmp/ip-demo/delegation.yaml up -d app`. Then in `/settings?open=mcp-servers` "Edit" `demo`, "Delegation adapter" `fake`, "Delegation audience" `https://demo.example.internal`, "Save server" (J11-S4).

| #   | Do                                                  | Expect                                                                                                                         |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Call `echo` on `/mcp/gateway/demo`                  | It answers                                                                                                                     |
| 2   | Open `/audit`, "Surface" `Gateway`, choose "Filter" | The `gateway.tools/call` row carries a delegation entry: adapter `fake`, a token id, the audience and an expiry; no token text |
| 3   | Look for the token the upstream received            | Not visible: the control port lists only the method and tool (GAP-L5-17)                                                       |

**Reset:** "Edit demo" > "Delegation adapter" "None: use the configured header" > "Save server"; `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:** The scene says the upstream receives a token naming the operator and the agent; the demo can only prove it through the audit row.

---

### K05-S2 Cannot mint (failure)

| Use case  | Actor                    | Help note  | e2e today | Automate |
| --------- | ------------------------ | ---------- | --------- | -------- |
| UC-K05 S2 | Agent; Identity provider | delegation | none      | no       |

**Start:** K05-S1 setup in place
**Setup:** the fake adapter always mints. To fail, use the Keycloak adapter with an address that does not answer (`docs/identity/delegation-keycloak.md`): in the override add `IP_DELEGATION_ADAPTERS: keycloak`, `IP_DELEGATION_KEYCLOAK_URL: https://auth.example.internal/realms/ops`, `IP_DELEGATION_KEYCLOAK_CLIENT_ID: infra-plane-exchange`, `IP_DELEGATION_KEYCLOAK_CLIENT_SECRET_ENV: IP_DELEGATION_KEYCLOAK_SECRET`, `IP_OIDC_KEEP_REFRESH_TOKEN: "on"` and `IP_SESSION_TOKEN_KEY_ENV: IP_SESSION_TOKEN_KEY`, and set those two secret variables to dummy values. Set `demo`'s adapter to `keycloak` in Settings. (Not run: untested on the demo; GAP-L5-18.)

| #   | Do                                                  | Expect                                                                      |
| --- | --------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Call `echo` on `/mcp/gateway/demo`                  | An error naming `delegation.unavailable` (or `delegation.refused`)          |
| 2   | `curl -s localhost:9508/upstream/calls`             | The call did not reach the upstream: the shared header was not used instead |
| 3   | Open `/audit`, "Surface" `Gateway`, choose "Filter" | A refused row with the reason                                               |
| 4   | In "Edit demo", choose "Check"                      | Not available for a server set up for delegation                            |

**Reset:** set the adapter back to "None: use the configured header"; `docker compose -f deploy/compose.demo.yaml up -d app`
**Notes:**

---

### K05-S3 Sign in again

| Use case  | Actor                    | Help note         | e2e today | Automate |
| --------- | ------------------------ | ----------------- | --------- | -------- |
| UC-K05 S3 | Owner; Identity provider | delegation, inbox | none      | no       |

**Start:** K05-S2 setup in place
**Setup:** the item appears only with the Keycloak adapter when the operator's refresh token is missing or refused. It cannot be made on the demo (GAP-L5-18).

| #   | Do                                               | Expect                                                                               |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| 1   | Make a delegated call that fails for the sign-in | An Inbox item "An operator needs to sign in again for their agents' delegated calls" |
| 2   | Open the item                                    | An action "Sign in again" leading to `/auth/sign-in`                                 |
| 3   | Choose "Sign in again" and sign in               | The item clears by itself                                                            |

**Reset:** none
**Notes:** One item per operator.
