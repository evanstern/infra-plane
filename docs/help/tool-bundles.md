---

name: tool-bundles
title: Tool bundles
description: What a tool bundle is, how to give an agent one instead of every server's tools, how to edit bundles in Settings, and how rate limits and tool search show.
kind: concept
page: null
related: [settings, write-a-policy, effect-classes, guard]
---

# Tool bundles

An agent that reaches an MCP server through infra-plane normally sees every tool that server offers.
A **bundle** is a short, named list of tools picked from your servers and served at its own address,
`/mcp/gateway/bundle/<name>`. Give an agent the bundle's address and it sees only those tools.

## Where to edit them

Open Settings, then the **MCP servers** section. Under the servers you will find **Tool bundles**.
Add a bundle with a name and one tool per row, written `ext.<server>.<tool>`; a row may end in `*`
to take every tool that starts that way, for example `ext.wiki.search_*`. Agents see each tool as
`<server>__<tool>`, so two servers can never clash.

A bundle that comes from your deployment's config file shows "from config". You can change its
description, tools or on and off setting here, and **Reset** returns it to the file. You cannot
delete it from the app.

## Giving an agent a bundle

1. Make an agent key that lists every server the bundle uses (a key sees only the tools of servers
   it lists).
2. Point the agent at the bundle's address, shown in the bundle's edit window.

A call to a tool that is not in the bundle is refused (`gateway.not_in_bundle`) and written to the
audit. A tool the Cedar policies forbid for that agent is not listed at all.

## Finding the right tool

When your deployment turns tool search on, every address also offers a tool called
`gateway__search_tools`. The agent describes what it wants and gets back the best matching tools it
may call. A bundle set to **Search only** lists just that tool, which suits a very large set of
tools. The audit records how long the question was, never what it said.

## Limits

A server or bundle can have limits on how often one agent, or all agents together, may call it.
They are set in the config file and shown in Settings as read-only text: calls a minute, the burst
size, and how many calls are left now. An agent over its limit gets "too many calls" with a time to
wait, and the audit shows the refusal with the reason `rate_limited`. The count is kept per gateway
process, so two gateways count separately.

Technical details, adapters and hooks are in `docs/mcp-gateway.md`.
