# Tool search: embeddings adapter

Ranks tools by cosine similarity between the query's vector and each tool's, taken from an
OpenAI-compatible `/v1/embeddings` server: a local model server such as Ollama, or a router. Use it
when queries are phrased differently from the tool descriptions. A tool's vector is cached by a hash
of its name, description and schema, so only new or changed tools are embedded.

If the server fails or answers badly, that query is ranked by the [lexical
adapter](tool-search-lexical.md) instead and a `gateway.search.fallback` audit entry is written. The
text sent for embedding is each tool's name, description and parameter names, and the query.

## Config keys

| Variable                         | Value                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| `IP_GATEWAY_TOOL_SEARCH`         | `on`                                                                               |
| `IP_GATEWAY_TOOL_SEARCH_ADAPTER` | `embeddings`                                                                       |
| `IP_GATEWAY_EMBED_URL`           | Required. Base URL; `/v1/embeddings` is added (a URL ending in `/v1` is accepted). |
| `IP_GATEWAY_EMBED_MODEL`         | Required. The model name the server knows.                                         |
| `IP_GATEWAY_EMBED_KEY_ENV`       | Optional. The NAME of the variable that holds the key; the key is never in config. |

Start-up fails, naming this page, when a key is missing, the URL is not http(s), or the named key
variable is not set.

## Example

```sh
IP_GATEWAY_TOOL_SEARCH=on
IP_GATEWAY_TOOL_SEARCH_ADAPTER=embeddings
IP_GATEWAY_EMBED_URL=http://models.example.internal:11434
IP_GATEWAY_EMBED_MODEL=demo-embed
IP_GATEWAY_EMBED_KEY_ENV=IP_GATEWAY_EMBED_KEY
IP_GATEWAY_EMBED_KEY=...   # from your vault
```

## How to verify

1. Call `gateway__search_tools` with a paraphrase that shares no words with the tool you expect; it
   should still rank first.
2. The audit entry shows `searchAdapter: embeddings`.
3. Stop the model server and search again: the answer still arrives, ranked lexically, and the audit
   shows a `gateway.search.fallback` entry and `searchAdapter: lexical`.
4. Neither the key nor the query text appears in the audit log.
