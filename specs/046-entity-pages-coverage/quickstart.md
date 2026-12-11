# Quickstart: Service pages and the coverage matrix

Demo stack with `IP_CATALOG=fake`, `IP_RUNTIME=fake`, `IP_HEALTH=fake`, signed in as the demo
operator.

1. `pnpm check`; the catalog contract suite passes for both adapters.
2. `/estate` shows the demo services against the built columns; one has an unpinned image gap.
3. Narrow (390 px): the gaps list.
4. Open a service: tabs with content only; breadcrumb to its stack.
5. Edit its purpose: saved, audited; a second stale save is refused as a conflict.
6. "Explain <name>" opens the assistant (or Ask) with the service as context.
7. Agent key: `list_services`, `get_service`, `get_coverage` answer; `update_service` refused.
8. Akashic adapter: tests against a fake MCP server only.
