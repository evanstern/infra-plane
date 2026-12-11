// The timeline service (spec 043): asks each event source for a page of its own events and merges
// them newest first. Nothing is stored. Sources adapt core services; they are not ports.
import type {
  EntityKey,
  TimelineEvent,
  TimelineKind,
  TimelinePosition,
} from "../domain/timeline.js";

/** What the service asks one source for; every field is already validated. */
export interface SourceQuery {
  readonly from?: Date;
  readonly to?: Date;
  readonly entity?: EntityKey;
  readonly kinds?: readonly TimelineKind[];
  /** An actor key as `actorKeyOf` writes it. */
  readonly actor?: string;
  /** Only events strictly older than this position. */
  readonly before?: TimelinePosition;
  readonly limit: number;
}

export interface SourceResult {
  /** Newest first, at most `limit`. */
  readonly events: readonly TimelineEvent[];
  /** Names of parts of this source that could not be read; the events above still stand. */
  readonly unreachable?: readonly string[];
}

export interface EventSource {
  readonly name: string;
  /** The service skips a source whose kinds miss the kind filter. */
  readonly kinds: readonly TimelineKind[];
  list(query: SourceQuery): Promise<SourceResult>;
}
