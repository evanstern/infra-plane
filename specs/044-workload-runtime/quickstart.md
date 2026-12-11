# Quickstart: Workload runtime

## Prerequisites

The demo stack (`pnpm dev`) with `IP_RUNTIME=fake`, signed in as the demo operator.

## Validate

1. `pnpm check` passes; the runtime port contract suite passes for both adapters.
2. Open a demo VM: its stacks are listed. Open a stack: workloads, volumes and networks as rows.
3. Stop a fake workload through the fake control: the stack and VM rows in the tree flag it.
4. Open the Logs tab: last lines; search narrows; Follow appends; Stop ends it.
5. Restart a workload: a pending plan; approve; apply; the plan succeeds; audit and timeline show it.
6. Change the fake workload's image between approve and apply: apply is refused as drift.
7. With an agent key: `list_runtime_hosts`, `get_stack`, `get_workload_logs` answer; `plan_change`
   proposes a restart; approve is refused for the agent.
8. Unset `IP_RUNTIME`/`IP_RUNTIME_HOSTS_FILE`: no stack level, no runtime tools, no routes answer
   anything but "not configured".
9. Docker adapter: run its tests against the fixture server only. No real host (OC-4).
