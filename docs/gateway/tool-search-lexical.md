# Tool search: lexical adapter

Ranks tools with BM25 over each tool's name, description and parameter names. Pure TypeScript in the
gateway, no dependency and no network. A name match counts triple. This is the adapter used when
search is on and no adapter is named.

## Config keys

| Variable                         | Value                                   |
| -------------------------------- | --------------------------------------- |
| `IP_GATEWAY_TOOL_SEARCH`         | `on`                                    |
| `IP_GATEWAY_TOOL_SEARCH_ADAPTER` | `lexical` (optional, it is the default) |

The embeddings keys must not be set. Nothing is searched until `IP_GATEWAY_TOOL_SEARCH=on`.

## Example

```sh
IP_GATEWAY_TOOL_SEARCH=on
```

Call the search tool on any endpoint, for example the bundle `triage`:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "gateway__search_tools",
    "arguments": { "query": "open a ticket", "limit": 3 }
  }
}
```

## How to verify

1. `tools/list` on `/mcp/gateway/demo` (or a bundle) now ends with `gateway__search_tools`.
2. Call it with a few words describing one of your tools: that tool is first in
   `structuredContent.results`, with a `score` and its `inputSchema`.
3. In the Audit page the call shows `searchAdapter: lexical` and the query's length, never its text.
4. Turn `IP_GATEWAY_TOOL_SEARCH` off: the tool is gone from the list.
