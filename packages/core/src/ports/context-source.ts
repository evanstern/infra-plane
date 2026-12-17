// Context-source port (specs/007-cited-qa/contracts/context-source-port.md,
// ADR-0007 as superseded by ADR-0015).

export interface SourceHit {
  readonly id: string;
  readonly title: string;
  readonly snippet: string | null;
  /** 1-based position in this source's result list. Never compared across sources. */
  readonly rank: number;
  /** Passage-level locator when the engine matched inside a document, for example "akashic:<id>#page=2". */
  readonly locator?: string;
  /** 1-based page of the matched passage, when the format has pages. */
  readonly page?: number;
  /** Heading the matched passage sits under. */
  readonly heading?: string;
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
  /**
   * True for a source that holds the operator's own material (spec 071 D4). Q&A searches it only
   * when the operator opts in for the question; agents, schedules and evals never do. Absent: false.
   */
  readonly personal?: boolean;
  /**
   * True for a source that Q&A and the assistant search by default but that agents, schedules and
   * evals use only when their call names it (spec 179 D3: the memory wiki). Absent: false.
   */
  readonly optIn?: boolean;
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
