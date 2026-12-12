// The timeline service (spec 043): asks each event source for a page of its own events and merges
// them newest first. Nothing is stored. Sources adapt core services; they are not ports.
import {
  TIMELINE_LIMIT_DEFAULT,
  TIMELINE_LIMIT_MAX,
  type TimelinePage,
} from "@infra-plane/contracts";
import {
  decodeCursor,
  type EntityKey,
  encodeCursor,
  isTimelineKind,
  mergeNewestFirst,
  parseEntityKey,
  TimelineError,
  type TimelineEvent,
  type TimelineKind,
  type TimelinePosition,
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

/** A timeline request as it arrives: wire strings, or typed values from the MCP tool. */
export interface TimelineQueryInput {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly entity?: string | undefined;
  /** Repeated, or comma-separated. */
  readonly kind?: string | readonly string[] | undefined;
  readonly actor?: string | undefined;
  readonly limit?: string | number | undefined;
  readonly cursor?: string | undefined;
}

export interface TimelineService {
  /** Throws TimelineError (`timeline.invalid_filter`, `timeline.invalid_cursor`) on a bad request. */
  list(query: TimelineQueryInput): Promise<TimelinePage>;
}

export interface TimelineServiceOptions {
  readonly sources: readonly EventSource[];
  /** Adds the incident an event belongs to (spec 066 D8); applied to the page served. */
  readonly decorate?: (events: readonly TimelineEvent[]) => Promise<TimelineEvent[]>;
}

const invalid = (param: string, why: string): TimelineError =>
  new TimelineError("timeline.invalid_filter", `${param}: ${why}`);

const parseDate = (param: "from" | "to", v: string | undefined): Date | undefined => {
  if (v === undefined) return undefined;
  const d = new Date(v);
  if (!/^\d{4}-\d{2}-\d{2}/.test(v) || Number.isNaN(d.getTime())) {
    throw invalid(param, "must be an ISO 8601 date-time");
  }
  return d;
};

const parseKinds = (v: string | readonly string[] | undefined): TimelineKind[] | undefined => {
  if (v === undefined) return undefined;
  const parts = (typeof v === "string" ? [v] : v).flatMap((s) => s.split(",")).map((s) => s.trim());
  if (parts.length === 0) throw invalid("kind", "must name at least one kind");
  const kinds: TimelineKind[] = [];
  for (const p of parts) {
    if (!isTimelineKind(p)) throw invalid("kind", `unknown kind "${p.slice(0, 40)}"`);
    if (!kinds.includes(p)) kinds.push(p);
  }
  return kinds;
};

const parseLimit = (v: string | number | undefined): number => {
  if (v === undefined) return TIMELINE_LIMIT_DEFAULT;
  const n = typeof v === "number" ? v : /^\d+$/.test(v.trim()) ? Number(v.trim()) : Number.NaN;
  if (!Number.isInteger(n) || n < 1 || n > TIMELINE_LIMIT_MAX) {
    throw invalid("limit", `must be a whole number from 1 to ${TIMELINE_LIMIT_MAX}`);
  }
  return n;
};

export const createTimelineService = (opts: TimelineServiceOptions): TimelineService => ({
  async list(input) {
    // Validate everything before any source is asked.
    const from = parseDate("from", input.from);
    const to = parseDate("to", input.to);
    if (from && to && from.getTime() > to.getTime()) {
      throw invalid("from", "must not be after to");
    }
    let entity: EntityKey | undefined;
    if (input.entity !== undefined) {
      const parsed = parseEntityKey(input.entity);
      if (!parsed)
        throw invalid(
          "entity",
          "must be vm:<vmid>, node:<name>, service:<name>, stack:<host>/<stack> or workload:<host>/<id>",
        );
      entity = parsed;
    }
    const kinds = parseKinds(input.kind);
    if (input.actor !== undefined && input.actor.trim() === "") {
      throw invalid("actor", "must not be empty");
    }
    const limit = parseLimit(input.limit);
    let before: TimelinePosition | undefined;
    if (input.cursor !== undefined) {
      const pos = decodeCursor(input.cursor);
      if (!pos) throw new TimelineError("timeline.invalid_cursor", "cursor does not decode");
      before = pos;
    }

    const query: SourceQuery = {
      // One more than a page, so the service can tell a last page from a full one.
      limit: limit + 1,
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(entity ? { entity } : {}),
      ...(kinds ? { kinds } : {}),
      ...(input.actor !== undefined ? { actor: input.actor } : {}),
      ...(before ? { before } : {}),
    };
    const asked = opts.sources.filter(
      (s) => kinds === undefined || s.kinds.some((k) => kinds.includes(k)),
    );
    const unreachable: string[] = [];
    const note = (name: string): void => {
      if (!unreachable.includes(name)) unreachable.push(name);
    };
    const lists = await Promise.all(
      asked.map(async (s): Promise<readonly TimelineEvent[]> => {
        try {
          const res = await s.list(query);
          for (const name of res.unreachable ?? []) note(name);
          return res.events;
        } catch {
          note(s.name);
          return [];
        }
      }),
    );

    const merged = mergeNewestFirst(lists, limit + 1);
    const page = merged.slice(0, limit);
    const events = opts.decorate ? await opts.decorate(page).catch(() => page) : page;
    const last = page[page.length - 1];
    return {
      events,
      nextCursor: merged.length > limit && last ? encodeCursor(last) : null,
      unreachable,
    };
  },
});
