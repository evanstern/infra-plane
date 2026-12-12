# Quickstart (demo, fakes)

1. Start the demo (`IP_DESIRED_STATE=fake`, `IP_DEPLOY=fake`, `IP_IAC=fake`). On Agents, add a
   schedule of kind "Drift check" and press Run now. The Drift report shows Last checked, the
   seeded stack drifts, one config drift and an Infrastructure section with one drifted workspace.
2. The Inbox shows a `drift.detected` item naming config evidence and one `iac.drifted` item.
3. On the demo stack `shop`, switch Reconcile on. Run the check twice: exactly one pending
   `stack.deploy` plan exists, requested by "drift.check".
4. Approve and apply that plan as the operator; the next check shows the stack in sync.
