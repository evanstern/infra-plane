---

number: 0007
title: The knowledge layer queries sources in place
date: 2026-12-08
status: Superseded by 0015
tags: [architecture, knowledge]
---

# ADR-0007: The knowledge layer queries sources in place

## Context

infra-plane answers questions with citations drawn from existing context engines (for example
Akashic, a repository knowledge graph served over MCP) and other stores. Three designs exist:

- **Federation:** query each source at question time.
- **Ingestion:** copy everything into one local index.
- **Pointer index:** keep local embeddings and pointers, and fetch content fresh.

The concerns are an extra hop and multiple sources of truth, fan-out latency (some engines
nest their own retrieval), and keeping copies in sync. Several observations shaped the choice:

- Engines often already index the same primary data, so a new index would be a copy of a copy.
- Akashic returns the source path and the indexed git commit, so a citation can point to the
  original file at a known version.
- Sources can disagree with each other before any new index exists.

## Decision

- **Copy no content.** The knowledge layer queries sources where they live.
- **Port contract.** Every context source implements two calls:
  - `search(query, deadline)` returns hits, each with an id, a title, an optional snippet
    and a rank.
  - `fetch(id)` returns the content, a reference to the original (path at version, or a URI)
    and the last-updated time.

  This follows the search/fetch tool convention already used by MCP connectors.
- **Query path:**
  1. Route each question to the likely sources.
  2. Fan out in parallel with a deadline per source.
  3. Return partial results, naming any source that timed out.
  4. Fuse the results by rank with Reciprocal Rank Fusion (source scores are not comparable).
  5. Fetch the top results.
  6. Answer citing chunk ids, and validate every citation.
- **Local state** is a short-lived cache plus a per-answer record of what was cited. The
  record is an audit trail, not a source of truth.
- **Staleness at citation time.** Compare a cited result's version with the source's
  current version, for example the indexed commit against the repository HEAD.
- **Pointer-index fallback, per adapter.** An adapter whose engine's own search is weak may
  keep local embeddings, ids and hashes behind the same port. The core cannot tell the
  difference.
- **Live state is a source.** The running system (hypervisor and container state) gets its
  own adapter. When documents and the running system disagree, the running system wins.

## Consequences

- Answer quality is capped by each engine's own search.
- Rank fusion is cruder than a single shared index, and no single semantic search spans all
  sources.
- Nothing needs syncing. A slow source degrades an answer instead of blocking it.

## References

- Microsoft 365 Copilot connectors (synced vs federated):
  https://learn.microsoft.com/en-us/microsoftsearch/connectors-overview
- RAGRoute, efficient federated search for RAG: https://arxiv.org/abs/2502.19280
- Reciprocal Rank Fusion in OpenSearch:
  https://opensearch.org/blog/introducing-reciprocal-rank-fusion-hybrid-search/
- Dean & Barroso, "The Tail at Scale", CACM 2013
- MCP search/fetch connector convention: https://developers.openai.com/api/docs/mcp
