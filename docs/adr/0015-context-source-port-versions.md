---

number: 0015
title: Context-source port with capabilities, deadlines and current versions
date: 2026-12-09
status: Accepted
tags: [architecture, knowledge]
---

# ADR-0015: Context-source port with capabilities, deadlines and current versions

This ADR supersedes ADR-0007 (accepted by the operator, 2026-12-09). It restates ADR-0007's decision in full and changes
only the port contract and the staleness rule.

## Context

ADR-0007 defines a context-source port with two calls, `search(query, deadline)` and
`fetch(id)`. It also requires comparing a cited result's version with the source's current
version, but gives the port no way to report that version.

Building the first sources for the cited Q&A slice (TASK-13, `specs/007-cited-qa`) showed three
gaps:

- **No current version.** Staleness needs the source's current version for a reference.
  Fetching the item again costs a full content read and copies content again.
- **No deadline on fetch.** The query path fetches the top results in parallel. A slow fetch
  must be abandoned like a slow search.
- **No `capabilities()`.** Constitution principle II requires every port to expose one, so the
  core can degrade when a source cannot report versions.

Staleness against "the repository HEAD" also needs a version-control adapter, which does not
exist yet. Akashic, the first document source, reports the commit it indexed and the entry's
own update time. It cannot report a repository's live head.

## Decision

- **Copy no content.** The knowledge layer queries sources where they live. (Unchanged.)
- **Port contract.** Every context source implements:
  - `capabilities()`: whether it reports current versions, and whether its items are documents
    or live state.
  - `search(query, deadline)`: hits, each with an id, a title, an optional snippet and a rank.
  - `fetch(id, deadline)`: the content, a reference to the original at a version (path at
    version, or a URI) and the last-updated time.
  - `currentVersion(ref, deadline)`: the source's current version for a reference, or a reason
    it cannot know it (unsupported, gone, unreachable). It never throws.
- **Query path:** unchanged from ADR-0007: route, fan out with per-source deadlines, return
  partial results naming timed-out sources, fuse with Reciprocal Rank Fusion, fetch the top
  results, answer citing chunk ids and validate every citation.
- **Local state:** unchanged: a short-lived cache plus a per-answer record of what was cited.
- **Staleness at citation time:** compare a cited version with the source's current version, as
  the source itself reports it. For an indexing engine this is "as indexed": a change upstream
  that the engine has not indexed is not shown as stale. The UI says "as indexed" for such
  sources. Comparing against a repository's live head waits for a version-control adapter.
- **Pointer-index fallback, per adapter:** unchanged.
- **Live state is a source,** and it wins when it disagrees with documents. (Unchanged.)

## Consequences

- Staleness checks cost one small call per cited reference, made lazily when a hover card opens.
- A source that cannot report versions still works; its citations show "version unknown".
- Staleness for indexed sources lags the source's own indexing. A version-control adapter can
  close that gap later without changing this port.
- The consequences of ADR-0007 still hold: answer quality is capped by each engine's search,
  fusion is cruder than one shared index, and nothing needs syncing.

## References

- ADR-0007 and its references.
- `specs/007-cited-qa/contracts/context-source-port.md` (the TypeScript contract).
- `specs/007-cited-qa/research.md` R2 (Akashic facts, checked 2026-12-09).
