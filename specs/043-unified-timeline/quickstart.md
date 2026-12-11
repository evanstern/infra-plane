# Quickstart: Unified change timeline

## Prerequisites

The demo stack as in the repository README (`pnpm dev`), signed in as the demo operator.

## Validate

1. `pnpm check` passes.
2. Propose, approve and apply a reboot on a demo VM. Open `/timeline`: three rows for the plan,
   newest first, each linking to `/plans/<id>`. The applied row shows its outcome.
3. Record a restore proof on a subject: a `restore-proof.recorded` row appears.
4. Filter to the VM's entity and to "last hour": only its rows remain; the address carries the
   filters; Back returns to the unfiltered list; "Clear" resets.
5. Load `/timeline?kind=nope`: the page names the bad filter.
6. With more than 50 events, scroll to the end: the next page loads with no repeat.
7. With an agent key, call the MCP tool `list_timeline` with the VM's entity: the same events.
8. Open the VM page's Changes tab (after TASK-97): the same rows as step 4 without the window.
9. `e2e/timeline.spec.ts` covers 2, 4, 6 and 8 in CI.
