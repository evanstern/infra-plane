# Tool search: fake adapter

For tests and the demo. A tool matches when any word of the query appears in its name or
description; matches come back in name order with the score 1. It is refused when
`NODE_ENV=production`.

## Config keys

| Variable                         | Value  |
| -------------------------------- | ------ |
| `IP_GATEWAY_TOOL_SEARCH`         | `on`   |
| `IP_GATEWAY_TOOL_SEARCH_ADAPTER` | `fake` |

## Example

```sh
IP_GATEWAY_TOOL_SEARCH=on
IP_GATEWAY_TOOL_SEARCH_ADAPTER=fake
```

## How to verify

Call `gateway__search_tools` with the query `echo` against the demo server (`IP_MCP_UPSTREAMS=fake`):
the results hold `echo` only, with score 1, and the order is the same on every call.
