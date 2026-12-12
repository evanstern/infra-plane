# Quickstart: Unified health

Demo stack with `IP_HEALTH=fake` and `IP_RUNTIME=fake`, signed in as the demo operator.

1. `pnpm check` passes; check-source and metrics-source contract suites pass for every adapter.
2. Open `/estate/reports/health`: fake checks by entity, a down check first.
3. Through the fake control, stop a check's results: within four intervals it is silent and listed
   under "Checks that need attention".
4. Set a fake host's disk to 92%: a critical disk-pressure finding on the host and its VM.
5. A fake workload with no log cap: "logs not capped" on its stack's Health tab.
6. Open a VM's Health tab: its checks, metrics and findings only.
7. Inbox (after TASK-98): the down check under Cannot wait; the silent one under This week.
8. With an agent key: `get_health_report` and `get_entity_health` answer the same data.
9. Gatus and Beszel adapters: tests against fixture servers only; no real monitor.
