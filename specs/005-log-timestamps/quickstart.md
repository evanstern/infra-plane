# Quickstart: validate task-log timestamps

Prerequisites: this branch, `pnpm install`, and the demo stack
(`docker compose -f deploy/compose.demo.yaml up -d --build --wait`).

1. `pnpm check`. Expected: green, including the new gate task-log tests and the record-store
   contract case on both stores.
2. Sign in to the demo, plan a reboot of a VM, approve it, and apply. Expected: the plan page's
   log shows a time column while lines arrive.
3. Wait one minute, then reload. Expected: the same lines show the same times, all earlier than
   the reload.
4. Call the MCP tool `get_task_log` for that plan. Expected: each line carries `at` with the same
   time as the page.
5. Run the e2e suite in both colour schemes (orchestrator). Expected: pass. The quickstart spec
   asserts a time cell in the task log.
