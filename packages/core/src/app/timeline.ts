// The timeline service (spec 043): asks each event source for a page of its own events and merges
// them newest first. Nothing is stored. Sources adapt core services; they are not ports.
import {
  TIMELINE_GROUP_PLAN,
  TIMELINE_LIMIT_DEFAULT,
  TIMELINE_LIMIT_MAX,
  TIMELINE_QUERY_MAX,
  TIMELINE_SEARCH_SCAN_MAX,
  type TimelinePage,
  type TimelinePlanEventView,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../domain/audit.js";
import {
  compareNewestFirst,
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
import { foldPlan, type PlanGroup } from "./timeline-plan-group.js";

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
  /**
   * Every recorded event of each plan this source holds events for, unfiltered, with the plan's
   * title (spec 145). Only a source that emits events with a `planId` implements it.
   */
  planGroups?(planIds: readonly string[]): Promise<ReadonlyMap<string, PlanGroup>>;
}

/** A timeline request as it arrives: wire strings, or typed values from the MCP tool. */
export interface TimelineQueryInput {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly entity?: string | undefined;
  /** Repeated, or comma-separated. */
  readonly kind?: string | readonly string[] | undefined;
  readonly actor?: string | undefined;
  /** Case-insensitive text search over summary, entity and parameters (spec 099 D3). */
  readonly q?: string | undefined;
  /** `plan`: one entry per plan, at its newest matching event (spec 145). */
  readonly group?: string | undefined;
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
  /** The labels of agent keys by key id (spec 099 D5); a key it does not know keeps its id. */
  readonly agentLabels?: () => Promise<ReadonlyMap<string, string>>;
}

/** True when the event's summary, entity or any parameter value contains `needle` (lower case). */
export const matchesText = (e: TimelineEvent, needle: string): boolean =>
  e.summary.toLowerCase().includes(needle) ||
  (e.entity?.toLowerCase().includes(needle) ?? false) ||
  Object.values(e.params ?? {}).some((v) => v.toLowerCase().includes(needle));

/** True when the event passes the request's filters other than the text search. */
const matchesFilters = (
  e: TimelineEvent,
  f: {
    from?: Date;
    to?: Date;
    entity?: EntityKey;
    kinds?: readonly TimelineKind[];
    actor?: string;
  },
): boolean => {
  const at = Date.parse(e.at);
  if (f.from && at < f.from.getTime()) return false;
  if (f.to && at > f.to.getTime()) return false;
  if (f.entity !== undefined && e.entity !== f.entity) return false;
  if (f.kinds !== undefined && !f.kinds.includes(e.kind)) return false;
  if (f.actor !== undefined && actorKeyOf(e.actor as Actor) !== f.actor) return false;
  return true;
};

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
    const q = input.q?.trim() ?? "";
    if (q.length > TIMELINE_QUERY_MAX) {
      throw invalid("q", `must be at most ${TIMELINE_QUERY_MAX} characters`);
    }
    if (input.group !== undefined && input.group !== TIMELINE_GROUP_PLAN) {
      throw invalid("group", `must be "${TIMELINE_GROUP_PLAN}"`);
    }
    const groupPlans = input.group === TIMELINE_GROUP_PLAN;
    const limit = parseLimit(input.limit);
    let before: TimelinePosition | undefined;
    if (input.cursor !== undefined) {
      const pos = decodeCursor(input.cursor);
      if (!pos) throw new TimelineError("timeline.invalid_cursor", "cursor does not decode");
      before = pos;
    }

    const base = {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(entity ? { entity } : {}),
      ...(kinds ? { kinds } : {}),
      ...(input.actor !== undefined ? { actor: input.actor } : {}),
    };
    const asked = opts.sources.filter(
      (s) => kinds === undefined || s.kinds.some((k) => kinds.includes(k)),
    );
    const unreachable: string[] = [];
    const note = (name: string): void => {
      if (!unreachable.includes(name)) unreachable.push(name);
    };
    /** The newest `size` events older than `after`, merged across sources. */
    const readPage = async (
      after: TimelinePosition | undefined,
      size: number,
    ): Promise<TimelineEvent[]> => {
      const query: SourceQuery = { ...base, limit: size, ...(after ? { before: after } : {}) };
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
      return mergeNewestFirst(lists, size);
    };
    const finish = async (
      page: readonly TimelineEvent[],
      nextCursor: string | null,
      searchedTo?: string | null,
    ): Promise<TimelinePage> => {
      let events = opts.decorate ? await opts.decorate(page).catch(() => [...page]) : [...page];
      if (opts.agentLabels) {
        const labels = await opts.agentLabels().catch(() => null);
        if (labels) {
          const relabel = <T extends TimelineEvent | TimelinePlanEventView>(e: T): T => {
            const label = e.actor.kind === "agent" ? labels.get(e.actor.keyId) : undefined;
            return label === undefined || e.actor.kind !== "agent"
              ? e
              : { ...e, actor: { ...e.actor, label } };
          };
          events = events.map((e) => {
            const out = relabel(e);
            return out.plan
              ? { ...out, plan: { ...out.plan, events: out.plan.events.map(relabel) } }
              : out;
          });
        }
      }
      return {
        events,
        nextCursor,
        unreachable,
        ...(searchedTo !== undefined ? { searchedTo } : {}),
      };
    };

    if (q === "" && !groupPlans) {
      // One more than a page, so the service can tell a last page from a full one.
      const merged = await readPage(before, limit + 1);
      const page = merged.slice(0, limit);
      const last = page[page.length - 1];
      return finish(page, merged.length > limit && last ? encodeCursor(last) : null);
    }

    // Text search (spec 099 D3): sources cannot match text, so read older pages until `limit`
    // matches are found or the scan cap is spent, then return what there is with a cursor.
    const needle = q.toLowerCase();
    const size = q === "" ? limit + 1 : TIMELINE_LIMIT_MAX;
    const planSources = opts.sources.filter((s) => s.planGroups !== undefined);
    /**
     * Folds a chunk's plan events (spec 145): a plan's entry sits on its newest event that matches
     * the filters and the search, so an event is kept only when it is that one. Reads each plan's
     * whole event list once, so a plan whose events straddle a page still shows once.
     */
    const fold = async (chunk: readonly TimelineEvent[]): Promise<TimelineEvent[]> => {
      const ids = [...new Set(chunk.flatMap((e) => (e.planId ? [e.planId] : [])))];
      if (ids.length === 0) return [...chunk];
      const groups = new Map<string, PlanGroup>();
      for (const s of planSources) {
        const found = await s.planGroups?.(ids).catch(() => {
          note(s.name);
          return undefined;
        });
        for (const [id, g] of found ?? []) if (!groups.has(id)) groups.set(id, g);
      }
      const out: TimelineEvent[] = [];
      for (const e of chunk) {
        const group = e.planId ? groups.get(e.planId) : undefined;
        if (!e.planId || !group) {
          out.push(e);
          continue;
        }
        const newest = group.events
          .filter((x) => matchesFilters(x, base) && (q === "" || matchesText(x, needle)))
          .sort(compareNewestFirst)[0];
        if (newest?.id === e.id) out.push(foldPlan(e.planId, group, e));
      }
      return out;
    };
    const matches: TimelineEvent[] = [];
    let scanned = 0;
    let position = before;
    let oldest: TimelineEvent | undefined;
    let exhausted = false;
    while (matches.length <= limit && scanned < TIMELINE_SEARCH_SCAN_MAX) {
      const room = Math.min(size, TIMELINE_SEARCH_SCAN_MAX - scanned);
      const merged = await readPage(position, room);
      const hits = q === "" ? merged : merged.filter((e) => matchesText(e, needle));
      matches.push(...(groupPlans ? await fold(hits) : hits));
      scanned += merged.length;
      const last = merged[merged.length - 1];
      if (last) {
        oldest = last;
        position = last;
      }
      if (merged.length < room) {
        exhausted = true;
        break;
      }
    }
    const page = matches.slice(0, limit);
    // Only a text search reports how far back it looked.
    const searched = (at: string | null): string | null | undefined => (q === "" ? undefined : at);
    if (matches.length > limit) {
      const last = page[page.length - 1];
      return finish(page, last ? encodeCursor(last) : null, searched(last?.at ?? null));
    }
    if (exhausted || !oldest) return finish(page, null, searched(oldest?.at ?? null));
    return finish(page, encodeCursor(oldest), searched(oldest.at));
  },
});
