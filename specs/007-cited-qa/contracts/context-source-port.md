# Contract: context-source port

**Decision**: ADR-0007, as superseded by ADR-0015 (accepted 2026-12-09) | **Spec**: FR-008–FR-013 | **Research**: R2, R3

```ts
export interface SourceHit {
  readonly id: string;
  readonly title: string;
  readonly snippet: string | null;
  /** 1-based position in this source's result list. Never compared across sources. */
  readonly rank: number;
}

export interface SourceRef {
  /** Source-specific locator, for example "repo:<name>/<path>#L10-L38" or "live:vm/<node>/<vmid>". */
  readonly locator: string;
  /** Version at fetch time: a commit, an updated-at time, or a read time. */
  readonly version: string;
  /** Link to the original, or null when the source has no addressable original. */
  readonly url: string | null;
}

export interface SourceItem {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly ref: SourceRef;
  readonly updatedAt: Date;
  /** "document" or "live". The prompt labels live chunks so live state wins (FR-013). */
  readonly kind: "document" | "live";
}

export type CurrentVersion =
  | { readonly known: true; readonly version: string }
  | {
      readonly known: false;
      readonly reason: "unsupported" | "gone" | "unreachable";
    };

export interface SourceCapabilities {
  /** False: currentVersion always returns { known: false, reason: "unsupported" }. */
  readonly currentVersion: boolean;
  /** "as-indexed": versions lag the engine's own indexing (ADR-0015). "live": versions are read times. */
  readonly versionBasis: "exact" | "as-indexed" | "live";
  readonly kind: "document" | "live";
}

export interface ContextSourcePort {
  /** Stable name from configuration, shown to the operator. */
  readonly name: string;
  capabilities(): SourceCapabilities;
  search(query: string, deadline: Date): Promise<SourceHit[]>;
  fetch(id: string, deadline: Date): Promise<SourceItem | null>;
  /** FR-009: the current version of a reference, or why it cannot be known. */
  currentVersion(ref: SourceRef, deadline: Date): Promise<CurrentVersion>;
}
```

## Rules

1. `search` and `fetch` throw only `PortError` with code `Unreachable` or `Invalid`. The query
   path treats any throw, or a deadline passing, as that source failing for this turn.
2. `fetch` returns `null` for an id that no longer exists.
3. `currentVersion` never throws; it returns `known: false` instead.
4. An adapter copies nothing into durable storage (FR-010).

`capabilities()`, the `fetch` deadline and `currentVersion` change ADR-0007's two-call contract.
ADR-0015 records that change; the operator accepted it on 2026-12-09.

## Contract suite (`packages/core/test/contract/context-source.ts`)

- `search` ranks start at 1 and are contiguous.
- `fetch` of a hit id returns an item whose `ref.version` is non-empty.
- `fetch` of an unknown id returns `null`.
- A source slower than the deadline is abandoned by the caller within 200 ms of it.
- `currentVersion` of a fetched ref returns `known: true` with the same version, or
  `known: false` with a reason.

- `capabilities()` is stable across calls, and `currentVersion: false` implies every
  `currentVersion` call returns `reason: "unsupported"`.

Adapters: `source-akashic`, `source-hypervisor` (real); `source-fake` (scripted).

> **Amended 2026-12-10 by spec 022 (TASK-26).** An HTTP 401 or 403 from the context source (Akashic) maps to
> `PortError("Forbidden")`, not `Unreachable`. The core lists the source under failed sources and the turn
> continues. The concrete adapter also exports a readiness `probe`, which
> is not part of this port.
