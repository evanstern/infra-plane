# Contract: context-source port

**Decision**: ADR-0007 | **Spec**: FR-008–FR-013 | **Research**: R2, R3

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

export interface ContextSourcePort {
  /** Stable name from configuration, shown to the operator. */
  readonly name: string;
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

`currentVersion` extends ADR-0007's two-call contract. ADR-0007 already requires comparing the
cited version with the source's current version, and this call is how a source answers that.

## Contract suite (`packages/core/test/contract/context-source.ts`)

- `search` ranks start at 1 and are contiguous.
- `fetch` of a hit id returns an item whose `ref.version` is non-empty.
- `fetch` of an unknown id returns `null`.
- A source slower than the deadline is abandoned by the caller within 200 ms of it.
- `currentVersion` of a fetched ref returns `known: true` with the same version, or
  `known: false` with a reason.

Adapters: `source-akashic`, `source-hypervisor` (real); `source-fake` (scripted).
